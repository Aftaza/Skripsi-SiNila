import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { WaterClarityRepository } from '../repositories/WaterClarityRepository';
import { DrainRecommendationService } from '../services/drainRecommendationService';
import { drainAckSchema } from '../validators/control.schema';

export class WaterClarityController extends BaseController {
  constructor(
    private readonly repo: WaterClarityRepository,
    private readonly drainService: DrainRecommendationService,
  ) {
    super();
  }

  async getLatest(req: Request, res: Response): Promise<void> {
    try {
      const nodeId = (req.query.nodeId as string) ?? 'node3';
      const record = await this.repo.findLatest(nodeId);
      this.handleSuccess(res, record ?? null);
    } catch (error) {
      this.handleError(error, res, 'WaterClarityController.getLatest');
    }
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId, startDate, endDate, page, limit } = req.query;
      const result = await this.repo.findMany({
        nodeId:    nodeId    as string | undefined,
        startDate: startDate as string | undefined,
        endDate:   endDate   as string | undefined,
        page:      page  ? parseInt(page  as string, 10) : 1,
        limit:     limit ? parseInt(limit as string, 10) : 50,
      });
      this.handlePaginated(res, result.data, {
        page:  page  ? parseInt(page  as string, 10) : 1,
        limit: limit ? parseInt(limit as string, 10) : 50,
        total: result.total,
      });
    } catch (error) {
      this.handleError(error, res, 'WaterClarityController.getHistory');
    }
  }

  async getDrainRecommendation(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.drainService.getToday();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'WaterClarityController.getDrainRecommendation');
    }
  }

  async ackDrainRecommendation(req: Request, res: Response): Promise<void> {
    try {
      const { status } = drainAckSchema.parse(req.body);
      const data = await this.drainService.ack(status);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'WaterClarityController.ackDrainRecommendation');
    }
  }
}
