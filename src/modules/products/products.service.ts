import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { AppError, badRequest, conflict, notFound } from '../../common/errors/AppError';
import { D, money } from '../../common/utils/money';
import { pageArgs } from '../../common/utils/pagination';
import { uniqueSlug } from '../../common/utils/slug';
import { auctionInclude, baseView } from '../auctions/auctions.view';
import { conditionsService } from '../conditions/conditions.service';
import { sniffImage, storage } from '../storage/storage';
import { adminProductsQuery, createProductSchema, publicProductsQuery, updateProductSchema } from './products.validation';

const AUCTION_MS = 24 * 60 * 60 * 1000;
const MAX_IMAGES = 8;
const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: 'asc' as const }, select: { id: true, imageUrl: true, sortOrder: true } },
  auction: { select: { id: true, status: true, startsAt: true, endsAt: true, currentHighestBid: true } },
} satisfies Prisma.ProductInclude;

type P = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const adminView = (p: P) => ({
  id: p.id,
  name: p.name,
  slug: p.slug,
  description: p.description,
  condition: p.condition,
  status: p.status,
  category: p.category,
  images: p.images,
  startingPrice: money(p.startingPrice),
  minimumIncrement: money(p.minimumIncrement),
  reservePrice: money(p.reservePrice),
  currency: p.currency,
  auction: p.auction ? { ...p.auction, currentHighestBid: money(p.auction.currentHighestBid) } : null,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

const publicView = (p: P) => {
  const v = adminView(p);
  const { reservePrice, ...rest } = v; // reserve is never public
  return { ...rest, hasReserve: reservePrice != null };
};

async function getOrThrow(id: string) {
  const p = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!p) throw notFound('Product');
  return p;
}

async function assertActiveCategory(categoryId: string) {
  const c = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!c) throw badRequest('CATEGORY_NOT_FOUND', 'Category does not exist');
  if (!c.isActive) throw badRequest('CATEGORY_INACTIVE', 'Category is inactive');
}

export const productsService = {
  // ---------- public ----------
  listPublic: async (q: z.infer<typeof publicProductsQuery>) => {
    const where: Prisma.ProductWhereInput = {
      status: 'PUBLISHED',
      ...(q.category ? { category: { slug: q.category } } : {}),
      ...(q.condition ? { condition: { in: q.condition } } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.product.findMany({ where, include: productInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...pageArgs(q) }),
      prisma.product.count({ where }),
    ]);
    return { items: rows.map(publicView), total };
  },

  getPublic: async (id: string) => {
    const p = await prisma.product.findFirst({ where: { id, status: 'PUBLISHED' }, include: productInclude });
    if (!p) throw notFound('Product');
    const auction = p.auction ? await prisma.auction.findUnique({ where: { id: p.auction.id }, include: auctionInclude }) : null;
    return { ...publicView(p), auction: auction ? baseView(auction) : null };
  },

  // ---------- admin ----------
  listAdmin: async (q: z.infer<typeof adminProductsQuery>) => {
    const where: Prisma.ProductWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.product.findMany({ where, include: productInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...pageArgs(q) }),
      prisma.product.count({ where }),
    ]);
    return { items: rows.map(adminView), total };
  },

  getAdmin: async (id: string) => adminView(await getOrThrow(id)),

  create: async (adminId: string, input: z.infer<typeof createProductSchema>) => {
    await assertActiveCategory(input.categoryId);
    await conditionsService.assertActive(input.condition);
    const p = await prisma.product.create({
      data: {
        name: input.name,
        slug: uniqueSlug(input.name),
        description: input.description,
        condition: input.condition,
        categoryId: input.categoryId,
        createdBy: adminId,
        startingPrice: D(input.startingPrice),
        minimumIncrement: D(input.minimumIncrement),
        reservePrice: input.reservePrice ? D(input.reservePrice) : null,
        currency: input.currency,
      },
      include: productInclude,
    });
    return adminView(p);
  },

  update: async (id: string, input: z.infer<typeof updateProductSchema>) => {
    const p = await getOrThrow(id);
    if (p.status === 'ARCHIVED') throw conflict('PRODUCT_ARCHIVED', 'Archived products cannot be edited');
    if (p.status === 'PUBLISHED') {
      // Terms bidders agreed to are frozen once published; only description is editable.
      const locked = Object.keys(input).filter((k) => k !== 'description');
      if (locked.length) throw conflict('PRODUCT_FIELD_LOCKED', 'These fields cannot change after publishing', { fields: locked });
    }
    if (input.categoryId) await assertActiveCategory(input.categoryId);
    if (input.condition && input.condition !== p.condition) await conditionsService.assertActive(input.condition);
    const startingPrice = input.startingPrice ?? money(p.startingPrice)!;
    const reserve = input.reservePrice === undefined ? money(p.reservePrice) : input.reservePrice;
    if (reserve && Number(reserve) < Number(startingPrice)) throw badRequest('INVALID_RESERVE', 'Reserve price must be at least the starting price');
    const updated = await prisma.product.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        condition: input.condition,
        categoryId: input.categoryId,
        startingPrice: input.startingPrice ? D(input.startingPrice) : undefined,
        minimumIncrement: input.minimumIncrement ? D(input.minimumIncrement) : undefined,
        reservePrice: input.reservePrice === undefined ? undefined : input.reservePrice === null ? null : D(input.reservePrice),
        currency: input.currency,
      },
      include: productInclude,
    });
    return adminView(updated);
  },

  publish: async (id: string, startsAtInput?: Date) => {
    return prisma.$transaction(async (tx) => {
      // Lock the product row so two concurrent publishes cannot both create an auction.
      const locked = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM products WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw notFound('Product');
      if (locked[0].status !== 'DRAFT') throw conflict('PRODUCT_NOT_DRAFT', 'Only draft products can be published');
      const p = await tx.product.findUniqueOrThrow({ where: { id }, include: { category: true, images: true } });
      if (!p.category.isActive) throw badRequest('CATEGORY_INACTIVE', 'Cannot publish into an inactive category');
      if (p.images.length === 0) throw badRequest('IMAGES_REQUIRED', 'At least one image is required to publish');
      if (p.currency !== env.PLATFORM_CURRENCY) throw badRequest('INVALID_CURRENCY', `Only ${env.PLATFORM_CURRENCY} is supported`);
      const now = new Date();
      const startsAt = startsAtInput ?? now;
      if (startsAt.getTime() < now.getTime() - 5000) throw badRequest('INVALID_START', 'startsAt must be now or in the future');
      const endsAt = new Date(startsAt.getTime() + AUCTION_MS);
      const auction = await tx.auction.create({
        data: {
          productId: id,
          startingPrice: p.startingPrice,
          minimumIncrement: p.minimumIncrement,
          reservePrice: p.reservePrice,
          currency: p.currency,
          startsAt,
          endsAt,
          status: startsAt.getTime() <= now.getTime() ? 'ACTIVE' : 'SCHEDULED',
        },
        include: auctionInclude,
      });
      await tx.product.update({ where: { id }, data: { status: 'PUBLISHED' } });
      return baseView(auction);
    });
  },

  archive: async (id: string) => {
    const p = await getOrThrow(id);
    if (p.status === 'ARCHIVED') return adminView(p);
    if (p.auction && (p.auction.status === 'ACTIVE' || p.auction.status === 'SCHEDULED'))
      throw conflict('AUCTION_IN_PROGRESS', 'Cancel the auction before archiving this product');
    const updated = await prisma.product.update({ where: { id }, data: { status: 'ARCHIVED' }, include: productInclude });
    return adminView(updated);
  },

  remove: async (id: string) => {
    const p = await getOrThrow(id);
    if (p.status !== 'DRAFT') throw conflict('PRODUCT_NOT_DRAFT', 'Only draft products can be deleted');
    await prisma.product.delete({ where: { id } });
    await Promise.all(p.images.map((i) => storage.remove(i.imageUrl)));
  },

  // ---------- images ----------
  addImages: async (id: string, files: Express.Multer.File[]) => {
    const p = await getOrThrow(id);
    if (p.status === 'ARCHIVED') throw conflict('PRODUCT_ARCHIVED', 'Archived products cannot be edited');
    if (files.length === 0) throw badRequest('NO_FILES', 'No image files were uploaded');
    if (p.images.length + files.length > MAX_IMAGES) throw badRequest('TOO_MANY_IMAGES', `A product can have at most ${MAX_IMAGES} images`);
    const checked = files.map((f) => {
      const ext = sniffImage(f.buffer);
      if (!ext) throw new AppError(415, 'UNSUPPORTED_IMAGE', 'Only JPEG, PNG and WebP images are accepted');
      return { f, ext };
    });
    const start = p.images.reduce((m, i) => Math.max(m, i.sortOrder + 1), 0);
    const urls: string[] = [];
    try {
      for (const { f, ext } of checked) urls.push(await storage.save(f.buffer, ext));
      await prisma.productImage.createMany({ data: urls.map((imageUrl, i) => ({ productId: id, imageUrl, sortOrder: start + i })) });
    } catch (e) {
      await Promise.all(urls.map((u) => storage.remove(u)));
      throw e;
    }
    return adminView(await getOrThrow(id));
  },

  removeImage: async (id: string, imageId: string) => {
    const p = await getOrThrow(id);
    if (p.status === 'ARCHIVED') throw conflict('PRODUCT_ARCHIVED', 'Archived products cannot be edited');
    const img = p.images.find((i) => i.id === imageId);
    if (!img) throw notFound('Image');
    if (p.status === 'PUBLISHED' && p.images.length <= 1) throw conflict('LAST_IMAGE', 'A published product must keep at least one image');
    await prisma.productImage.delete({ where: { id: imageId } });
    await storage.remove(img.imageUrl);
    return adminView(await getOrThrow(id));
  },
};
