import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { AppetiteService } from '../services/appetiteService';
import { queryParamsSchema, nodeIdParamSchema } from '../validators/telemetry.schema';
import { appetiteBurstsQuerySchema, appetiteBurstLabelSchema, appetiteSweepSchema } from '../validators/control.schema';
import { z } from 'zod';

const idParamSchema = z.object({ id: z.string().min(1) });

export class AppetiteController extends BaseController {
  constructor(private readonly service: AppetiteService) {
    super();
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const filters = queryParamsSchema.parse(req.query);
      const { data, total } = await this.service.getHistory(filters);
      this.handlePaginated(res, data, { page: filters.page, limit: filters.limit, total });
    } catch (error) {
      this.handleError(error, res, 'AppetiteController.getHistory');
    }
  }

  async getLatest(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = nodeIdParamSchema.parse(req.params);
      const data = await this.service.getLatest(nodeId);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'AppetiteController.getLatest');
    }
  }

  // Phase 7 (PLAN §1.2) — kalibrasi burst appetite
  async getBursts(req: Request, res: Response): Promise<void> {
    try {
      const { page, limit, labeled } = appetiteBurstsQuerySchema.parse(req.query);
      const { data, total } = await this.service.getBursts({ page, limit, labeled });
      this.handlePaginated(res, data, { page, limit, total });
    } catch (error) {
      this.handleError(error, res, 'AppetiteController.getBursts');
    }
  }

  async labelBurst(req: Request, res: Response): Promise<void> {
    try {
      const { id } = idParamSchema.parse(req.params);
      const { label } = appetiteBurstLabelSchema.parse(req.body);
      const data = await this.service.labelBurst(id, label);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'AppetiteController.labelBurst');
    }
  }

  async sweep(req: Request, res: Response): Promise<void> {
    try {
      const grid = appetiteSweepSchema.parse(req.body ?? {});
      const data = await this.service.sweep(grid);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'AppetiteController.sweep');
    }
  }
}
