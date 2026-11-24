import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(8),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  BCRYPT_ROUNDS: z.coerce.number().default(12),
  PLATFORM_CURRENCY: z.string().length(3).default('INR'),
  DEFAULT_COUNTRY_CODE: z.string().default('91'),
  CORS_ORIGINS: z.string().default(''),
  ENABLE_JOBS: z.enum(['true', 'false']).default('true'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default('uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(), // for S3-compatible services (MinIO, R2, Spaces...)
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false'),
  S3_PUBLIC_BASE_URL: z.string().optional(), // CDN / custom domain; default is the bucket's own URL
  S3_KEY_PREFIX: z.string().default('products'),
  PUBLIC_BASE_URL: z.string().default('http://localhost:3000'),
  SEED_ADMIN_EMAIL: z.string().default('admin@example.com'),
  SEED_ADMIN_PASSWORD: z.string().default('ChangeMe123!'),
  SEED_ADMIN_PHONE: z.string().default('+919999999999'),
});

export const env = schema
  .refine((e) => e.STORAGE_DRIVER !== 's3' || (e.S3_BUCKET && e.S3_REGION), {
    message: 'STORAGE_DRIVER=s3 requires S3_BUCKET and S3_REGION',
    path: ['S3_BUCKET'],
  })
  .refine((e) => !!e.S3_ACCESS_KEY_ID === !!e.S3_SECRET_ACCESS_KEY, {
    message: 'Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither (to use an IAM role / default AWS credential chain)',
    path: ['S3_ACCESS_KEY_ID'],
  })
  .parse(process.env);
