import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { FeedingService } from '../services/feedingService';
import { queryParamsSchema, nodeIdParamSchema } from '../validators/telemetry.schema';

export class FeedingController extends BaseController {
  constructor(private readonly service: FeedingService) {
    super();
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const filters = queryParamsSchema.parse(req.query);
      const { data, total } = await this.service.getHistory(filters);
      this.handlePaginated(res, data, { page: filters.page, limit: filters.limit, total });
    } catch (error) {
      this.handleError(error, res, 'FeedingController.getHistory');
    }
  }

  async getLatest(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = nodeIdParamSchema.parse(req.params);
      const data = await this.service.getLatest(nodeId);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'FeedingController.getLatest');
    }
  }
}
