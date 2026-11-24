import { prisma } from '../../config/database';
import { conflict, notFound } from '../../common/errors/AppError';
import { slugify } from '../../common/utils/slug';

const pub = { id: true, name: true, slug: true, description: true, imageUrl: true } as const;

export const categoriesService = {
  listPublic: () => prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: pub }),

  getPublic: async (slug: string) => {
    const c = await prisma.category.findFirst({ where: { slug, isActive: true }, select: pub });
    if (!c) throw notFound('Category');
    return c;
  },

  listAdmin: async () => {
    const rows = await prisma.category.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } } });
    return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
  },

  create: async (input: { name: string; description?: string; imageUrl?: string }) => {
    const slug = slugify(input.name);
    if (await prisma.category.findUnique({ where: { slug } })) throw conflict('CATEGORY_EXISTS', 'A category with this name already exists');
    return prisma.category.create({ data: { ...input, slug } });
  },

  update: async (id: string, input: { name?: string; description?: string; imageUrl?: string }) => {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw notFound('Category');
    const data: any = { ...input };
    if (input.name && input.name !== existing.name) {
      data.slug = slugify(input.name);
      const clash = await prisma.category.findUnique({ where: { slug: data.slug } });
      if (clash && clash.id !== id) throw conflict('CATEGORY_EXISTS', 'A category with this name already exists');
    }
    return prisma.category.update({ where: { id }, data });
  },

  setStatus: async (id: string, isActive: boolean) => {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw notFound('Category');
    return prisma.category.update({ where: { id }, data: { isActive } });
  },
};
