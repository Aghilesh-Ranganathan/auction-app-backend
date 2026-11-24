import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

export const CATEGORIES = ['Mobiles', 'Laptops', 'Electronics', 'Vehicles', 'Fashion', 'Home Appliances', 'Furniture', 'Sports', 'Other'];
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Idempotent: initial admin + base categories. Also called by the sample-data script. */
export async function seedBase(prisma: PrismaClient) {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!';
  const phone = process.env.SEED_ADMIN_PHONE ?? '+919999999999';
  const admin = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { name: 'Administrator', email, phone, passwordHash: await bcrypt.hash(password, 12), role: 'ADMIN' },
  });
  for (const name of CATEGORIES)
    await prisma.category.upsert({ where: { slug: slugify(name) }, update: {}, create: { name, slug: slugify(name) } });
  return { admin, email };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedBase(prisma)
    .then(({ email }) => console.log(`Seeded admin ${email} and ${CATEGORIES.length} categories`))
    .finally(() => prisma.$disconnect());
}
