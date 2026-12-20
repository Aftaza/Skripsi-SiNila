import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { CalibrationRepository } from '../repositories/CalibrationRepository';
import { MqttService } from '../services/mqttService';
import { calibrationSchema } from '../validators/calibration.schema';

export class CalibrationController extends BaseController {
  constructor(
    private readonly calibrationRepo: CalibrationRepository,
    private readonly mqttService: MqttService,
  ) {
    super();
  }

  async getCalibration(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = req.params;
      const record = await this.calibrationRepo.findOrDefault(nodeId);
      this.handleSuccess(res, record);
    } catch (error) {
      this.handleError(error, res, 'CalibrationController.getCalibration');
    }
  }

  async updateCalibration(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = req.params;
      const data = calibrationSchema.parse(req.body);
      const record = await this.calibrationRepo.upsert(nodeId, data);
      this.mqttService.publishCalibrationCommand(nodeId, {
        ph_v4:           record.ph_v4,
        ph_v7:           record.ph_v7,
        ph_v10:          record.ph_v10,
        mq135_r0:        record.mq135_r0,
        mq135_rl:        record.mq135_rl,
        tinggi_sensor:   record.tinggi_sensor,
        mq135_reg_a:     record.mq135_reg_a,
        mq135_reg_b:     record.mq135_reg_b,
        mq135_warmup_ms: record.mq135_warmup_ms,
      });
      this.handleSuccess(res, record);
    } catch (error) {
      this.handleError(error, res, 'CalibrationController.updateCalibration');
    }
  }
}
