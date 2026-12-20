import prisma from '../config/prisma';
import { CalibrationRecord } from '../types';

const DEFAULTS = {
  ph_v4:           3.200,
  ph_v7:           2.832,
  ph_v10:          2.474,
  mq135_r0:        85.0,
  mq135_rl:        10.0,
  tinggi_sensor:   120.0,
  mq135_reg_a:     116.6020682,
  mq135_reg_b:     -2.769034857,
  mq135_warmup_ms: 1_800_000,
};

type CalibrationInputData = Partial<{
  ph_v4: number; ph_v7: number; ph_v10: number;
  mq135_r0: number; mq135_rl: number; tinggi_sensor: number;
  mq135_reg_a: number; mq135_reg_b: number; mq135_warmup_ms: number;
}>;

export class CalibrationRepository {
  async findOrDefault(nodeId: string): Promise<CalibrationRecord> {
    const row = await prisma.nodeCalibration.findUnique({ where: { nodeId } });
    if (!row) {
      return { node_id: nodeId, updated_at: new Date().toISOString(), ...DEFAULTS };
    }
    return {
      node_id:         row.nodeId,
      ph_v4:           row.phV4,
      ph_v7:           row.phV7,
      ph_v10:          row.phV10,
      mq135_r0:        row.mq135R0,
      mq135_rl:        row.mq135Rl,
      tinggi_sensor:   row.tinggiSensor,
      mq135_reg_a:     row.mq135RegA,
      mq135_reg_b:     row.mq135RegB,
      mq135_warmup_ms: row.mq135WarmupMs,
      updated_at:      row.updatedAt.toISOString(),
    };
  }

  async upsert(nodeId: string, data: CalibrationInputData): Promise<CalibrationRecord> {
    const current = await this.findOrDefault(nodeId);
    const merged = {
      phV4:          data.ph_v4           ?? current.ph_v4,
      phV7:          data.ph_v7           ?? current.ph_v7,
      phV10:         data.ph_v10          ?? current.ph_v10,
      mq135R0:       data.mq135_r0        ?? current.mq135_r0,
      mq135Rl:       data.mq135_rl        ?? current.mq135_rl,
      tinggiSensor:  data.tinggi_sensor   ?? current.tinggi_sensor,
      mq135RegA:     data.mq135_reg_a     ?? current.mq135_reg_a,
      mq135RegB:     data.mq135_reg_b     ?? current.mq135_reg_b,
      mq135WarmupMs: data.mq135_warmup_ms ?? current.mq135_warmup_ms,
    };
    const row = await prisma.nodeCalibration.upsert({
      where:  { nodeId },
      create: { nodeId, ...merged },
      update: merged,
    });
    return {
      node_id:         row.nodeId,
      ph_v4:           row.phV4,
      ph_v7:           row.phV7,
      ph_v10:          row.phV10,
      mq135_r0:        row.mq135R0,
      mq135_rl:        row.mq135Rl,
      tinggi_sensor:   row.tinggiSensor,
      mq135_reg_a:     row.mq135RegA,
      mq135_reg_b:     row.mq135RegB,
      mq135_warmup_ms: row.mq135WarmupMs,
      updated_at:      row.updatedAt.toISOString(),
    };
  }
}
