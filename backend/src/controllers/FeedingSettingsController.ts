import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { FeedingSettingsService } from '../services/feedingSettingsService';
import { feedingSettingsPutSchema } from '../validators/control.schema';

export class FeedingSettingsController extends BaseController {
  constructor(private readonly service: FeedingSettingsService) {
    super();
  }

  async get(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.service.get();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'FeedingSettingsController.get');
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const input = feedingSettingsPutSchema.parse(req.body);
      const data = await this.service.update(input);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'FeedingSettingsController.update');
    }
  }
}
