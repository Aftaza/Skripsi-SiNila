import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import archiver from 'archiver';
import { Response } from 'express';
import { SnapshotRepository } from '../repositories/SnapshotRepository';
import { WaterClarityService } from './waterClarityService';
import { LeftoverDetectionService } from './leftoverDetectionService';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { ClarityBurstService } from './clarityBurstService';
import type { MqttService } from './mqttService';

const UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'snapshots');

interface SaveSnapshotParams {
  nodeId: string;
  mode: string;
  trigger?: string;
  sessionId?: string;
  phValue?: number;
  temperatureValue?: number;
  uploadedAt?: Date;
  fileBuffer: Buffer;
  mimetype: string;
  fileSize: number;
}

export class SnapshotService {
  constructor(
    private readonly repository: SnapshotRepository,
    private readonly clarityService?: WaterClarityService,
    private readonly leftoverService?: LeftoverDetectionService,
    private readonly mqttService?: MqttService,
    private readonly settingsRepo?: SystemSettingsRepository,
    private readonly clarityBurstService?: ClarityBurstService,
  ) {}

  ensureUploadDir(): void {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  }

  async saveSnapshot(params: SaveSnapshotParams) {
    if (params.mimetype !== 'image/jpeg') {
      const error = new Error('Only JPEG files are accepted') as Error & { statusCode: number };
      error.statusCode = 400;
      throw error;
    }

    if (params.fileSize > 2 * 1024 * 1024) {
      const error = new Error('File too large, max 2MB') as Error & { statusCode: number };
      error.statusCode = 400;
      throw error;
    }

    // ESP32-CAM AI-Thinker dipasang terbalik — rotate 180° sebelum diproses lebih lanjut
    const rotatedBuffer = await sharp(params.fileBuffer).rotate(180).toBuffer();

    // Phase 6: burst kejernihan (session_id berprefiks "clarity-"). Ingest in-memory ke
    // ClarityBurstService lalu kembali; tidak memicu hook leftover. Frame terakhir
    // disimpan ClarityBurstService lewat saveBurstFrame saat burst selesai.
    if (this.clarityBurstService?.isBurstSession(params.sessionId)) {
      await this.clarityBurstService.ingestFrame(params.sessionId!, rotatedBuffer, params.mode);
      return { clarityBurst: true as const };
    }

    const filename = this.writeFile(params.nodeId, rotatedBuffer);

    // Satu query settings dipakai kedua hook di bawah; non-fatal — bila gagal, fallback ke env saja.
    let inferenceSettings = { clarityInferenceEnabled: true, leftoverInferenceEnabled: true };
    try {
      if (this.settingsRepo) inferenceSettings = await this.settingsRepo.get();
    } catch (err) {
      console.error('[SnapshotService] Failed to load inference settings, falling back to env only:', err);
    }

    const recordedAt = params.uploadedAt ?? new Date();

    if (this.leftoverService && process.env.LEFTOVER_DETECTION_ENABLED === 'true' && inferenceSettings.leftoverInferenceEnabled) {
      setImmediate(async () => {
        try {
          const result = await this.leftoverService!.analyzeBuffer(rotatedBuffer);
          await this.leftoverService!.persistResult(params.nodeId, result, filename, recordedAt);
          // Keputusan #5: re-publish ke topik lama supaya kartu real-time frontend tetap hidup
          if (!result.metrics.skipReason) {
            this.mqttService?.publishLeftoverResult(params.nodeId, result.detected, result.coveragePercent);
          }
          console.log(`[Leftover] detected=${result.detected} coverage=${result.coveragePercent}% ${result.metrics.skipReason ?? ''}`);
        } catch (err) {
          console.error('[Leftover] Analysis failed (non-fatal):', err);
        }
      });
    }

    if (this.clarityService && process.env.WATER_CLARITY_ENABLED === 'true' && inferenceSettings.clarityInferenceEnabled) {
      setImmediate(async () => {
        try {
          const result = await this.clarityService!.analyzeBuffer(rotatedBuffer);
          await this.clarityService!.persistResult(params.nodeId, result, filename, recordedAt);
          if (result.status) console.log(`[Clarity] ${result.status} idx=${result.clarityIndex?.toFixed(1)}`);
        } catch (err) {
          console.error('[Clarity] Analysis failed (non-fatal):', err);
        }
      });
    }

    return this.repository.create({
      nodeId: params.nodeId,
      filename,
      filePath: `uploads/snapshots/${filename}`,
      mode: params.mode,
      triggerReason: params.trigger,
      fileSize: rotatedBuffer.length,
      sessionId: params.sessionId,
      phValue: params.phValue,
      temperatureValue: params.temperatureValue,
      uploadedAt: params.uploadedAt,
    });
  }

  private writeFile(nodeId: string, buffer: Buffer): string {
    this.ensureUploadDir();
    const timestamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const filename = `${timestamp}_${nodeId}.jpg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
    return filename;
  }

  // Frame representatif burst kejernihan → file + SnapshotRecord (tampil di Data Collection).
  async saveBurstFrame(nodeId: string, buffer: Buffer, sessionId: string, mode: string): Promise<string> {
    const filename = this.writeFile(nodeId, buffer);
    await this.repository.create({
      nodeId,
      filename,
      filePath: `uploads/snapshots/${filename}`,
      mode,
      triggerReason: 'clarity_burst',
      fileSize: buffer.length,
      sessionId,
      uploadedAt: new Date(), // jam proses (FAKETIME-aware), bukan default now() Postgres
    });
    return filename;
  }

  async streamZip(
    res: Response,
    filters: { nodeId?: string; startDate?: string; endDate?: string },
  ): Promise<void> {
    // Ambil SEMUA snapshot yang lolos filter — limit 500 lama membuat isi ZIP
    // tidak cocok dengan jumlah di galeri saat rentang tanggal >500 foto.
    // Hitung total dulu, lalu satu fetch sebesar total (bebas drift pagination).
    const baseFilter = {
      nodeId: filters.nodeId,
      startDate: filters.startDate,
      endDate: filters.endDate,
      page: 1,
    };
    const { total } = await this.repository.findMany({ ...baseFilter, limit: 1 });
    const { data } = await this.repository.findMany({
      ...baseFilter,
      limit: Math.max(total, 1),
    });

    const archive = archiver('zip', { zlib: { level: 6 } });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="sinila-dataset-${Date.now()}.zip"`);

    archive.pipe(res);

    for (const snap of data) {
      const absPath = path.join(process.cwd(), snap.filePath);
      if (fs.existsSync(absPath)) {
        archive.file(absPath, { name: snap.filename });
      }
    }

    await archive.finalize();
  }
}
