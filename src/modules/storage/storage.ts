import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../../config/env';

// Storage is behind this interface so Cloudinary / S3 can replace the local driver.
export interface Storage {
  save(buffer: Buffer, ext: string): Promise<string>;
  remove(url: string): Promise<void>;
}

class LocalStorage implements Storage {
  private dir = path.resolve(env.UPLOAD_DIR);
  async save(buffer: Buffer, ext: string) {
    await fs.mkdir(this.dir, { recursive: true });
    const name = `${crypto.randomUUID()}.${ext}`;
    await fs.writeFile(path.join(this.dir, name), buffer);
    return `${env.PUBLIC_BASE_URL}/uploads/${name}`;
  }
  async remove(url: string) {
    const name = path.basename(url);
    await fs.rm(path.join(this.dir, name), { force: true });
  }
}

const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

type S3Like = { send(command: any): Promise<unknown> };
export type S3Options = { bucket: string; region: string; keyPrefix: string; publicBaseUrl: string; client: S3Like };

/** S3 / S3-compatible driver. The client is injectable so it can be unit-tested without AWS. */
export class S3Storage implements Storage {
  constructor(private o: S3Options) {}
  async save(buffer: Buffer, ext: string) {
    const key = `${this.o.keyPrefix}/${crypto.randomUUID()}.${ext}`;
    await this.o.client.send(
      new PutObjectCommand({
        Bucket: this.o.bucket,
        Key: key,
        Body: buffer,
        ContentType: CONTENT_TYPES[ext] ?? 'application/octet-stream',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return `${this.o.publicBaseUrl}/${key}`;
  }
  async remove(url: string) {
    const prefix = `${this.o.publicBaseUrl}/`;
    if (!url.startsWith(prefix)) return; // not one of ours (e.g. an old local URL)
    await this.o.client.send(new DeleteObjectCommand({ Bucket: this.o.bucket, Key: url.slice(prefix.length) }));
  }
}

function createStorage(): Storage {
  if (env.STORAGE_DRIVER !== 's3') return new LocalStorage();
  const bucket = env.S3_BUCKET!;
  const region = env.S3_REGION!;
  const client = new S3Client({
    region,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    // Without explicit keys the SDK falls back to its default chain (IAM role, env, profile).
    ...(env.S3_ACCESS_KEY_ID ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY! } } : {}),
  });
  const publicBaseUrl = (
    env.S3_PUBLIC_BASE_URL ??
    (env.S3_ENDPOINT
      ? `${env.S3_ENDPOINT.replace(/\/$/, '')}/${bucket}`
      : `https://${bucket}.s3.${region}.amazonaws.com`)
  ).replace(/\/$/, '');
  return new S3Storage({ bucket, region, keyPrefix: env.S3_KEY_PREFIX.replace(/^\/|\/$/g, ''), publicBaseUrl, client });
}

export const storage: Storage = createStorage();

// Content sniffing (magic bytes), not the client-supplied mimetype/extension.
export function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}
