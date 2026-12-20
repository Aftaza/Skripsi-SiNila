import { Router } from 'express';
import { AuthController } from '../controllers/AuthController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';

export const createAuthRoutes = (controller: AuthController): Router => {
  const router = Router();

  router.post('/register', asyncErrorWrapper((req, res) => controller.register(req, res)));
  router.post('/login', asyncErrorWrapper((req, res) => controller.login(req, res)));

  return router;
};
