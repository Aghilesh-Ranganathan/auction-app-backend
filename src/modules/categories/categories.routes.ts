import { Router } from 'express';
import { adminOnly } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, created, ok } from '../../common/utils/response';
import { pageMeta } from '../../common/utils/pagination';
import { auctionsService } from '../auctions/auctions.service';
import { idParam } from '../auctions/auctions.validation';
import { categoriesService } from './categories.service';
import { categoryAuctionsQuery, createCategorySchema, slugParam, statusSchema, updateCategorySchema } from './categories.validation';

export const categoriesRouter = Router();
categoriesRouter.get('/', asyncHandler(async (_req, res) => ok(res, await categoriesService.listPublic(), 'Categories fetched successfully')));
// Category details plus its active auctions (paginated), per the spec.
categoriesRouter.get('/:slug', validate({ params: slugParam, query: categoryAuctionsQuery }), asyncHandler(async (req, res) => {
  const category = await categoriesService.getPublic(req.params.slug);
  const q = req.query as any;
  const { items, total } = await auctionsService.list({ category: category.slug, status: 'ACTIVE', sortBy: q.sortBy, page: q.page, limit: q.limit } as any);
  ok(res, { ...category, auctions: items }, 'Category fetched successfully', pageMeta(q, total));
}));

export const adminCategoriesRouter = Router();
adminCategoriesRouter.use(adminOnly);
adminCategoriesRouter.post('/', validate({ body: createCategorySchema }), asyncHandler(async (req, res) =>
  created(res, await categoriesService.create(req.body), 'Category created')));
adminCategoriesRouter.get('/', asyncHandler(async (_req, res) => ok(res, await categoriesService.listAdmin())));
adminCategoriesRouter.patch('/:id', validate({ params: idParam, body: updateCategorySchema }), asyncHandler(async (req, res) =>
  ok(res, await categoriesService.update(req.params.id, req.body), 'Category updated')));
adminCategoriesRouter.patch('/:id/status', validate({ params: idParam, body: statusSchema }), asyncHandler(async (req, res) =>
  ok(res, await categoriesService.setStatus(req.params.id, req.body.isActive), 'Category status updated')));
