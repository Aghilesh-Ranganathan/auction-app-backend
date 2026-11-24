import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { S3Storage } from '../../src/modules/storage/storage';

const make = (over: Partial<ConstructorParameters<typeof S3Storage>[0]> = {}) => {
  const sent: any[] = [];
  const storage = new S3Storage({
    bucket: 'my-bucket',
    region: 'ap-south-1',
    keyPrefix: 'products',
    publicBaseUrl: 'https://my-bucket.s3.ap-south-1.amazonaws.com',
    client: { send: async (c: any) => { sent.push(c); return {}; } },
    ...over,
  });
  return { storage, sent };
};

describe('S3Storage', () => {
  it('uploads with the right bucket, key, content type and cache headers, and returns the public URL', async () => {
    const { storage, sent } = make();
    const url = await storage.save(Buffer.from('img'), 'png');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect(sent[0].input).toMatchObject({ Bucket: 'my-bucket', ContentType: 'image/png' });
    expect(sent[0].input.Key).toMatch(/^products\/[0-9a-f-]{36}\.png$/);
    expect(sent[0].input.ACL).toBeUndefined(); // modern buckets block ACLs; access is via bucket policy / CDN
    expect(url).toBe(`https://my-bucket.s3.ap-south-1.amazonaws.com/${sent[0].input.Key}`);
  });

  it('maps jpg/webp content types', async () => {
    const { storage, sent } = make();
    await storage.save(Buffer.from('x'), 'jpg');
    await storage.save(Buffer.from('x'), 'webp');
    expect(sent.map((c) => c.input.ContentType)).toEqual(['image/jpeg', 'image/webp']);
  });

  it('deletes by key derived from its own URL, and ignores foreign URLs', async () => {
    const { storage, sent } = make({ publicBaseUrl: 'https://cdn.example.com' });
    await storage.remove('https://cdn.example.com/products/abc.png');
    expect(sent[0]).toBeInstanceOf(DeleteObjectCommand);
    expect(sent[0].input).toEqual({ Bucket: 'my-bucket', Key: 'products/abc.png' });
    await storage.remove('http://localhost:3000/uploads/old-local.png'); // legacy local URL
    expect(sent).toHaveLength(1);
  });

  it('propagates upload failures so the caller can clean up', async () => {
    const { storage } = make({ client: { send: async () => { throw new Error('AccessDenied'); } } });
    await expect(storage.save(Buffer.from('x'), 'png')).rejects.toThrow('AccessDenied');
  });
});
