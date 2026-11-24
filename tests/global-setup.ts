import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://auction:auction@localhost:5434/auction_test?schema=public';
  // Create the test database if missing (connect to the maintenance DB first).
  const admin = new PrismaClient({ datasources: { db: { url: url.replace(/\/auction_test/, '/postgres') } } });
  try {
    await admin.$executeRawUnsafe('CREATE DATABASE auction_test');
  } catch {
    /* already exists */
  } finally {
    await admin.$disconnect();
  }
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'ignore' });
}
