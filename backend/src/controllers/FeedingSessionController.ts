import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { FeedingSessionService } from '../services/feedingSessionService';
import { FeedingSessionRepository } from '../repositories/FeedingSessionRepository';

export class FeedingSessionController extends BaseController {
  constructor(
    private readonly service: FeedingSessionService,
    private readonly repo: FeedingSessionRepository,
  ) {
    super();
  }

  async getHistory(req: Request, res: Response): Promise<void> {
    try {
      const page  = req.query.page  ? parseInt(req.query.page  as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const { data, total } = await this.repo.findMany(page, limit);
      this.handlePaginated(res, data, { page, limit, total });
    } catch (error) {
      this.handleError(error, res, 'FeedingSessionController.getHistory');
    }
  }

  async start(req: Request, res: Response): Promise<void> {
    try {
      const nodeId = typeof req.body?.nodeId === 'string' && req.body.nodeId ? req.body.nodeId : undefined;
      const sessionId = await this.service.start(nodeId);
      this.handleSuccess(res, { sessionId });
    } catch (error) {
      this.handleError(error, res, 'FeedingSessionController.start');
    }
  }

  async stop(_req: Request, res: Response): Promise<void> {
    try {
      const stopped = this.service.stop();
      if (!stopped) {
        res.status(409).json({
          success: false,
          error: { message: 'No active feeding session', context: 'FeedingSessionController.stop' },
        });
        return;
      }
      this.handleSuccess(res, { message: 'Stop requested' });
    } catch (error) {
      this.handleError(error, res, 'FeedingSessionController.stop');
    }
  }
}
