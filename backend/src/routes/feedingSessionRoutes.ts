import { Router } from 'express';
import { FeedingSessionController } from '../controllers/FeedingSessionController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createFeedingSessionRoutes = (controller: FeedingSessionController): Router => {
  const router = Router();
  router.use(authMiddleware);
  router.get('/', asyncErrorWrapper((req, res) => controller.getHistory(req, res)));
  return router;
};
