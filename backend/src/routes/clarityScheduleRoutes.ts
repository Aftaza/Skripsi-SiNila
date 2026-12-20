import { Router } from 'express';
import { ClarityScheduleController } from '../controllers/ClarityScheduleController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createClarityScheduleRoutes = (controller: ClarityScheduleController): Router => {
  const router = Router();
  router.get('/', asyncErrorWrapper((req, res) => controller.get(req, res)));
  router.put('/', authMiddleware, asyncErrorWrapper((req, res) => controller.update(req, res)));
  return router;
};
