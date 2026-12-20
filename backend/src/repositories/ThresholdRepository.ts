import prisma from '../config/prisma';
import { ThresholdRecord } from '../types';

const DEFAULTS = {
  batas_atas:       59.0,
  batas_bawah:      50.0,
  batas_nh3:        1.5,
  batas_kotor:      18500,
  batas_bersih:     20000,
  timeout_isi_ms:   3_600_000,
  timeout_kuras_ms: 1_800_000,
};

type ThresholdInputData = Partial<{
  batas_atas: number; batas_bawah: number; batas_nh3: number;
  batas_kotor: number; batas_bersih: number;
  timeout_isi_ms: number; timeout_kuras_ms: number;
}>;

export class ThresholdRepository {
  async findOrDefault(nodeId: string): Promise<ThresholdRecord> {
    const row = await prisma.nodeThreshold.findUnique({ where: { nodeId } });
    if (!row) {
      return { node_id: nodeId, updated_at: new Date().toISOString(), ...DEFAULTS };
    }
    return {
      node_id:          row.nodeId,
      batas_atas:       row.batasAtas,
      batas_bawah:      row.batasBawah,
      batas_nh3:        row.batasNh3,
      batas_kotor:      row.batasKotor,
      batas_bersih:     row.batasBersih,
      timeout_isi_ms:   row.timeoutIsiMs,
      timeout_kuras_ms: row.timeoutKurasMs,
      updated_at:       row.updatedAt.toISOString(),
    };
  }

  async upsert(nodeId: string, data: ThresholdInputData): Promise<ThresholdRecord> {
    const current = await this.findOrDefault(nodeId);
    const merged = {
      batasAtas:      data.batas_atas       ?? current.batas_atas,
      batasBawah:     data.batas_bawah      ?? current.batas_bawah,
      batasNh3:       data.batas_nh3        ?? current.batas_nh3,
      batasKotor:     data.batas_kotor      ?? current.batas_kotor,
      batasBersih:    data.batas_bersih     ?? current.batas_bersih,
      timeoutIsiMs:   data.timeout_isi_ms   ?? current.timeout_isi_ms,
      timeoutKurasMs: data.timeout_kuras_ms ?? current.timeout_kuras_ms,
    };
    const row = await prisma.nodeThreshold.upsert({
      where:  { nodeId },
      create: { nodeId, ...merged },
      update: merged,
    });
    return {
      node_id:          row.nodeId,
      batas_atas:       row.batasAtas,
      batas_bawah:      row.batasBawah,
      batas_nh3:        row.batasNh3,
      batas_kotor:      row.batasKotor,
      batas_bersih:     row.batasBersih,
      timeout_isi_ms:   row.timeoutIsiMs,
      timeout_kuras_ms: row.timeoutKurasMs,
      updated_at:       row.updatedAt.toISOString(),
    };
  }
}
