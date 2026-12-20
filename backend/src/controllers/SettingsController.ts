import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { SettingsService } from '../services/settingsService';
import { FeedingScheduleService } from '../services/feedingScheduleService';
import { settingsSchema, feedingScheduleTimesSchema, inferenceSettingsSchema } from '../validators/control.schema';

export class SettingsController extends BaseController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly scheduleService: FeedingScheduleService,
  ) {
    super();
  }

  async getSettings(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.settingsService.getSettings();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.getSettings');
    }
  }

  async updateSettings(req: Request, res: Response): Promise<void> {
    try {
      const { feedMaxDistanceCm } = settingsSchema.parse(req.body);
      const data = await this.settingsService.updateSettings(feedMaxDistanceCm);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.updateSettings');
    }
  }

  async getSchedules(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.scheduleService.getSchedules();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.getSchedules');
    }
  }

  async replaceSchedules(req: Request, res: Response): Promise<void> {
    try {
      const { schedules } = feedingScheduleTimesSchema.parse(req.body);
      const data = await this.scheduleService.replaceSchedules(schedules);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.replaceSchedules');
    }
  }

  async getInferenceSettings(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.settingsService.getInferenceSettings();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.getInferenceSettings');
    }
  }

  async updateInferenceSettings(req: Request, res: Response): Promise<void> {
    try {
      const input = inferenceSettingsSchema.parse(req.body);
      const data = await this.settingsService.updateInferenceSettings(input);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'SettingsController.updateInferenceSettings');
    }
  }
}
