import { defineConfig } from 'vitest/config';

const base = process.env.TEST_DATABASE_URL ?? 'postgresql://auction:auction@localhost:5434/auction_test?schema=public';

export default defineConfig({
  test: {
    globalSetup: ['tests/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: base,
      JWT_ACCESS_SECRET: 'test-secret-test-secret',
      BCRYPT_ROUNDS: '4',
      ENABLE_JOBS: 'false',
      PLATFORM_CURRENCY: 'INR',
      UPLOAD_DIR: '.test-uploads',
    },
  },
});
