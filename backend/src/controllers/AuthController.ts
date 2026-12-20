import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { AuthService } from '../services/authService';
import { registerSchema, loginSchema } from '../validators/auth.schema';

export class AuthController extends BaseController {
  constructor(private readonly authService: AuthService) {
    super();
  }

  async register(req: Request, res: Response): Promise<void> {
    try {
      const { email, password } = registerSchema.parse(req.body);
      const user = await this.authService.register(email, password);
      this.handleSuccess(res, user, 201);
    } catch (error) {
      this.handleError(error, res, 'AuthController.register');
    }
  }

  async login(req: Request, res: Response): Promise<void> {
    try {
      const { email, password } = loginSchema.parse(req.body);
      const result = await this.authService.login(email, password);
      this.handleSuccess(res, result);
    } catch (error) {
      this.handleError(error, res, 'AuthController.login');
    }
  }
}
