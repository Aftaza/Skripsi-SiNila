import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { ClarityScheduleService } from '../services/clarityScheduleService';
import { claritySchedulePutSchema } from '../validators/control.schema';

export class ClarityScheduleController extends BaseController {
  constructor(private readonly service: ClarityScheduleService) {
    super();
  }

  async get(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.service.get();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'ClarityScheduleController.get');
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const { enabled, entries } = claritySchedulePutSchema.parse(req.body);
      const data = await this.service.update(enabled, entries);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'ClarityScheduleController.update');
    }
  }
}
