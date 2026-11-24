import { Router } from 'express';
import { adminOnly } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, created, ok } from '../../common/utils/response';
import { idParam } from '../auctions/auctions.validation';
import { conditionsService } from './conditions.service';
import { conditionStatusSchema, createConditionSchema, updateConditionSchema } from './conditions.validation';

export const conditionsRouter = Router();
conditionsRouter.get('/', asyncHandler(async (_req, res) => ok(res, await conditionsService.listPublic(), 'Conditions fetched successfully')));

export const adminConditionsRouter = Router();
adminConditionsRouter.use(adminOnly);
adminConditionsRouter.get('/', asyncHandler(async (_req, res) => ok(res, await conditionsService.listAdmin())));
adminConditionsRouter.post('/', validate({ body: createConditionSchema }), asyncHandler(async (req, res) =>
  created(res, await conditionsService.create(req.body), 'Condition created')));
adminConditionsRouter.patch('/:id', validate({ params: idParam, body: updateConditionSchema }), asyncHandler(async (req, res) =>
  ok(res, await conditionsService.update(req.params.id, req.body), 'Condition updated')));
adminConditionsRouter.patch('/:id/status', validate({ params: idParam, body: conditionStatusSchema }), asyncHandler(async (req, res) =>
  ok(res, await conditionsService.setStatus(req.params.id, req.body.isActive), 'Condition status updated')));
