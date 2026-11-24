import { Router } from 'express';
import { adminRouter } from '../modules/admin/admin.routes';
import { auctionsRouter } from '../modules/auctions/auctions.routes';
import { authRouter } from '../modules/auth/auth.routes';
import { adminCategoriesRouter, categoriesRouter } from '../modules/categories/categories.routes';
import { adminProductsRouter, productsRouter } from '../modules/products/products.routes';
import { usersRouter } from '../modules/users/users.routes';

export const apiRouter = Router();
apiRouter.get('/health', (_req, res) => res.json({ success: true, message: 'ok', data: { time: new Date() }, meta: {} }));
apiRouter.use('/auth', authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/categories', categoriesRouter);
apiRouter.use('/products', productsRouter);
apiRouter.use('/auctions', auctionsRouter);
apiRouter.use('/admin/categories', adminCategoriesRouter);
apiRouter.use('/admin/products', adminProductsRouter);
apiRouter.use('/admin', adminRouter);
