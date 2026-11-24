import { Router } from 'express';
import multer from 'multer';
import { adminOnly } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, created, ok } from '../../common/utils/response';
import { pageMeta } from '../../common/utils/pagination';
import { idParam } from '../auctions/auctions.validation';
import { productsService } from './products.service';
import {
  adminProductsQuery, createProductSchema, imageParams, publicProductsQuery, publishSchema, updateProductSchema,
} from './products.validation';

export const productsRouter = Router();
productsRouter.get('/', validate({ query: publicProductsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await productsService.listPublic(req.query as any);
  ok(res, items, 'Products fetched successfully', pageMeta(req.query as any, total));
}));
productsRouter.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await productsService.getPublic(req.params.id), 'Product fetched successfully')));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 8 } });

export const adminProductsRouter = Router();
adminProductsRouter.use(adminOnly);
adminProductsRouter.post('/', validate({ body: createProductSchema }), asyncHandler(async (req, res) =>
  created(res, await productsService.create(req.user!.id, req.body), 'Product draft created')));
adminProductsRouter.get('/', validate({ query: adminProductsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await productsService.listAdmin(req.query as any);
  ok(res, items, 'Products fetched successfully', pageMeta(req.query as any, total));
}));
adminProductsRouter.get('/:id', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await productsService.getAdmin(req.params.id))));
adminProductsRouter.patch('/:id', validate({ params: idParam, body: updateProductSchema }), asyncHandler(async (req, res) =>
  ok(res, await productsService.update(req.params.id, req.body), 'Product updated')));
adminProductsRouter.delete('/:id', validate({ params: idParam }), asyncHandler(async (req, res) => {
  await productsService.remove(req.params.id);
  ok(res, null, 'Product deleted');
}));
adminProductsRouter.post('/:id/publish', validate({ params: idParam, body: publishSchema }), asyncHandler(async (req, res) =>
  created(res, await productsService.publish(req.params.id, req.body.startsAt), 'Product published and auction created')));
adminProductsRouter.patch('/:id/archive', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await productsService.archive(req.params.id), 'Product archived')));
adminProductsRouter.post('/:id/images', validate({ params: idParam }), upload.array('images', 8), asyncHandler(async (req, res) =>
  created(res, await productsService.addImages(req.params.id, (req.files as Express.Multer.File[]) ?? []), 'Images uploaded')));
adminProductsRouter.delete('/:id/images/:imageId', validate({ params: imageParams }), asyncHandler(async (req, res) =>
  ok(res, await productsService.removeImage(req.params.id, req.params.imageId), 'Image removed')));
