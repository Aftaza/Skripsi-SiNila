import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { LeftoverService } from '../services/leftoverService';
import { queryParamsSchema, nodeIdParamSchema } from '../validators/telemetry.schema';

export class LeftoverController extends BaseController {
  constructor(private readonly service: LeftoverService) {
    super();
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const filters = queryParamsSchema.parse(req.query);
      const { data, total } = await this.service.getHistory(filters);
      this.handlePaginated(res, data, { page: filters.page, limit: filters.limit, total });
    } catch (error) {
      this.handleError(error, res, 'LeftoverController.getHistory');
    }
  }

  async getLatest(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = nodeIdParamSchema.parse(req.params);
      const data = await this.service.getLatest(nodeId);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'LeftoverController.getLatest');
    }
  }
}
