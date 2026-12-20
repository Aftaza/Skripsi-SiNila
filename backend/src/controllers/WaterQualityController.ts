import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { WaterQualityService } from '../services/waterQualityService';
import { queryParamsSchema, nodeIdParamSchema, exportQueryParamsSchema } from '../validators/telemetry.schema';

export class WaterQualityController extends BaseController {
  constructor(private readonly service: WaterQualityService) {
    super();
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const filters = queryParamsSchema.parse(req.query);
      const { data, total } = await this.service.getHistory(filters);
      this.handlePaginated(res, data, { page: filters.page, limit: filters.limit, total });
    } catch (error) {
      this.handleError(error, res, 'WaterQualityController.getHistory');
    }
  }

  async getLatest(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = nodeIdParamSchema.parse(req.params);
      const data = await this.service.getLatest(nodeId);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'WaterQualityController.getLatest');
    }
  }

  async exportCsv(req: Request, res: Response): Promise<void> {
    try {
      const filters = exportQueryParamsSchema.parse(req.query);
      const csv = await this.service.exportCsv(filters);
      const filename = `water-quality_${filters.nodeId ?? 'all'}_${filters.startDate.slice(0, 10)}_${filters.endDate.slice(0, 10)}.csv`;
      res.status(200);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (error) {
      this.handleError(error, res, 'WaterQualityController.exportCsv');
    }
  }
}
