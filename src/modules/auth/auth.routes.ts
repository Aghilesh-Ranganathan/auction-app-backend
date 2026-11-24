import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth';
import { authLimiter } from '../../common/middleware/rateLimit';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, created, ok } from '../../common/utils/response';
import { loginSchema, refreshSchema, registerSchema } from './auth.validation';
import { authService } from './auth.service';

export const authRouter = Router();

authRouter.post('/register', authLimiter, validate({ body: registerSchema }), asyncHandler(async (req, res) =>
  created(res, await authService.register(req.body), 'Registered successfully')));

authRouter.post('/login', authLimiter, validate({ body: loginSchema }), asyncHandler(async (req, res) =>
  ok(res, await authService.login(req.body.email, req.body.password), 'Logged in')));

authRouter.post('/refresh', authLimiter, validate({ body: refreshSchema }), asyncHandler(async (req, res) =>
  ok(res, await authService.refresh(req.body.refreshToken), 'Token refreshed')));

authRouter.post('/logout', authenticate, validate({ body: refreshSchema }), asyncHandler(async (req, res) => {
  await authService.logout(req.user!.id, req.body.refreshToken);
  ok(res, null, 'Logged out');
}));

authRouter.get('/me', authenticate, asyncHandler(async (req, res) => ok(res, await authService.me(req.user!.id))));
