import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { CycleService } from '../services/cycleService';
import { FcrService } from '../services/fcrService';
import {
  cycleCreateSchema,
  cycleCloseSchema,
  sampleCreateSchema,
  mortalityCreateSchema,
  cycleIdParamSchema,
  sampleIdParamSchema,
} from '../validators/cycle.schema';

export class CycleController extends BaseController {
  constructor(
    private readonly cycleService: CycleService,
    private readonly fcrService: FcrService,
  ) {
    super();
  }

  async list(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.cycleService.list();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.list');
    }
  }

  async create(req: Request, res: Response): Promise<void> {
    try {
      const input = cycleCreateSchema.parse(req.body);
      const data = await this.cycleService.create(input);
      this.handleSuccess(res, data, 201);
    } catch (error) {
      this.handleError(error, res, 'CycleController.create');
    }
  }

  async getActive(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.cycleService.getActive();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.getActive');
    }
  }

  async close(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const { endedAt } = cycleCloseSchema.parse(req.body ?? {});
      const data = await this.cycleService.close(id, endedAt);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.close');
    }
  }

  async listSamples(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const data = await this.cycleService.listSamples(id);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.listSamples');
    }
  }

  async addSample(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const input = sampleCreateSchema.parse(req.body);
      const data = await this.cycleService.addSample(id, input);
      this.handleSuccess(res, data, 201);
    } catch (error) {
      this.handleError(error, res, 'CycleController.addSample');
    }
  }

  async deleteSample(req: Request, res: Response): Promise<void> {
    try {
      const { id, sampleId } = sampleIdParamSchema.parse(req.params);
      await this.cycleService.deleteSample(id, sampleId);
      this.handleSuccess(res, null);
    } catch (error) {
      this.handleError(error, res, 'CycleController.deleteSample');
    }
  }

  async listMortality(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const data = await this.cycleService.listMortality(id);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.listMortality');
    }
  }

  async addMortality(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const input = mortalityCreateSchema.parse(req.body);
      const data = await this.cycleService.addMortality(id, input);
      this.handleSuccess(res, data, 201);
    } catch (error) {
      this.handleError(error, res, 'CycleController.addMortality');
    }
  }

  async getFcr(req: Request, res: Response): Promise<void> {
    try {
      const { id } = cycleIdParamSchema.parse(req.params);
      const data = await this.fcrService.compute(id);
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.getFcr');
    }
  }

  async getComparison(req: Request, res: Response): Promise<void> {
    try {
      const data = await this.fcrService.compareAll();
      this.handleSuccess(res, data);
    } catch (error) {
      this.handleError(error, res, 'CycleController.getComparison');
    }
  }
}
