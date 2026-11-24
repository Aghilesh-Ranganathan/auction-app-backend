import { prisma } from '../../config/database';
import { badRequest, conflict, notFound } from '../../common/errors/AppError';

const pub = { code: true, name: true, description: true } as const;
const order = [{ sortOrder: 'asc' as const }, { name: 'asc' as const }];

/** "Like new" -> "LIKE_NEW". The code is fixed at creation so products and saved filters keep working after a rename. */
const toCode = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '_')
    .toUpperCase()
    .slice(0, 40);

export const conditionsService = {
  listPublic: () => prisma.condition.findMany({ where: { isActive: true }, orderBy: order, select: pub }),

  listAdmin: async () => {
    const rows = await prisma.condition.findMany({ orderBy: order, include: { _count: { select: { products: true } } } });
    return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
  },

  create: async (input: { name: string; description?: string }) => {
    const code = toCode(input.name);
    if (!code) throw badRequest('INVALID_CONDITION_NAME', 'Name must contain letters or numbers');
    if (await prisma.condition.findUnique({ where: { code } })) throw conflict('CONDITION_EXISTS', 'A condition with this name already exists');
    const last = await prisma.condition.aggregate({ _max: { sortOrder: true } });
    return prisma.condition.create({ data: { ...input, code, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  },

  update: async (id: string, input: { name?: string; description?: string; sortOrder?: number }) => {
    if (!(await prisma.condition.findUnique({ where: { id } }))) throw notFound('Condition');
    return prisma.condition.update({ where: { id }, data: input });
  },

  setStatus: async (id: string, isActive: boolean) => {
    if (!(await prisma.condition.findUnique({ where: { id } }))) throw notFound('Condition');
    return prisma.condition.update({ where: { id }, data: { isActive } });
  },

  /** New or edited products may only use an existing, active condition. */
  assertActive: async (code: string) => {
    const c = await prisma.condition.findUnique({ where: { code } });
    if (!c) throw badRequest('CONDITION_NOT_FOUND', 'Condition does not exist');
    if (!c.isActive) throw badRequest('CONDITION_INACTIVE', 'Condition is inactive');
  },
};
