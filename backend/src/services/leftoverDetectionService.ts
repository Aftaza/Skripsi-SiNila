import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import path from 'path';
import { LeftoverRepository } from '../repositories/LeftoverRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { LeftoverResult } from '../types';
import { MODE_UJI } from '../utils/modeUji';

const MODEL_PATH = path.join(process.cwd(), 'models', 'pakan_model.onnx');
const GRID_COLS = 8;
const GRID_ROWS = 6;
const CELL_SIZE = 128;
const TOTAL_CELLS = GRID_COLS * GRID_ROWS; // 48

// Phase 7 (PLAN §3/§6): ambang pindah ke DB (SystemSettings.leftoverCellThreshold/
// leftoverCoverageMin), dibaca ulang tiap analyzeBuffer supaya PUT /api/feeding-settings
// langsung berlaku tanpa restart. Env lama tetap jadi default saat baris belum pernah
// di-set (SystemSettingsRepository.get()).

// ponytail: ROI v1 = seluruh frame (kamera fixed saat cek leftover). Sel yang
// selalu memuat rim kolam bisa dikecualikan statis via env (index grid 0-47,
// row-major, koma-pisah). ROI adaptif pan/tilt menyusul bila terbukti perlu.
const EXCLUDED_CELLS = new Set(
  (process.env.LEFTOVER_EXCLUDED_CELLS ?? '')
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n)),
);

const NIGHT_LUMA_THRESHOLD = 50; // sama pola night-guard waterClarityService

export class LeftoverDetectionService {
  private session: ort.InferenceSession | null = null;

  constructor(
    private readonly repo: LeftoverRepository,
    private readonly settingsRepo: SystemSettingsRepository,
  ) {}

  private async getSession(): Promise<ort.InferenceSession> {
    if (!this.session) {
      this.session = await ort.InferenceSession.create(MODEL_PATH);
    }
    return this.session;
  }

  async analyzeBuffer(uprightBuffer: Buffer): Promise<LeftoverResult> {
    const tStart = performance.now();
    const settings = await this.settingsRepo.get();
    const cellThreshold = settings.leftoverCellThreshold;
    const coverageMin   = settings.leftoverCoverageMin;

    // Night-guard: mean luma di resolusi kecil (pola sama waterClarityService)
    const { data: smallData, info: smallInfo } = await sharp(uprightBuffer)
      .resize(320, 240, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const smallPixelCount = smallInfo.width * smallInfo.height;
    let sumLuma = 0;
    for (let i = 0; i < smallPixelCount; i++) {
      const r = smallData[i * smallInfo.channels];
      const g = smallData[i * smallInfo.channels + 1];
      const b = smallData[i * smallInfo.channels + 2];
      sumLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const meanLuma = sumLuma / smallPixelCount;

    if (meanLuma < NIGHT_LUMA_THRESHOLD) {
      return { detected: false, coveragePercent: null, metrics: { skipReason: 'night' } };
    }

    // Crop grid 8x6 dari resolusi ASLI (JANGAN downscale — objek kecil/ADR-004)
    const meta = await sharp(uprightBuffer).metadata();
    const W = meta.width ?? 1024;
    const H = meta.height ?? 768;
    const cellW = Math.floor(W / GRID_COLS);
    const cellH = Math.floor(H / GRID_ROWS);

    const cellBuffers = await Promise.all(
      Array.from({ length: TOTAL_CELLS }, (_, idx) => {
        const row = Math.floor(idx / GRID_COLS);
        const col = idx % GRID_COLS;
        return sharp(uprightBuffer)
          .extract({ left: col * cellW, top: row * cellH, width: cellW, height: cellH })
          .resize(CELL_SIZE, CELL_SIZE, { fit: 'fill' })
          .removeAlpha()
          .raw()
          .toBuffer();
      }),
    );

    const tensorData = new Float32Array(TOTAL_CELLS * CELL_SIZE * CELL_SIZE * 3);
    for (let c = 0; c < TOTAL_CELLS; c++) {
      const cellData = cellBuffers[c];
      const base = c * CELL_SIZE * CELL_SIZE * 3;
      for (let i = 0; i < CELL_SIZE * CELL_SIZE * 3; i++) {
        tensorData[base + i] = cellData[i];
      }
    }

    const session = await this.getSession();
    const tensor = new ort.Tensor('float32', tensorData, [TOTAL_CELLS, CELL_SIZE, CELL_SIZE, 3]);
    const tRun = performance.now();
    const results = await session.run({ input_cells: tensor });
    const onnxMs = performance.now() - tRun;
    const probs = results['p_pakan'].data as Float32Array;

    const cells: number[] = [];
    let posCount = 0;
    let validCount = 0;
    for (let i = 0; i < TOTAL_CELLS; i++) {
      const p = probs[i];
      cells.push(Math.round(p * 1000) / 1000);
      if (EXCLUDED_CELLS.has(i)) continue;
      validCount++;
      if (p >= cellThreshold) posCount++;
    }

    const coveragePercent = validCount > 0 ? (posCount / validCount) * 100 : 0;
    const detected = coveragePercent >= coverageMin;

    if (MODE_UJI) {
      console.log(`[UJI backend] sisa pakan total=${(performance.now() - tStart).toFixed(1)} ms ` +
                  `onnx=${onnxMs.toFixed(1)} ms (48 sel) hasil=${detected ? 'ADA' : 'TIDAK'} ${coveragePercent.toFixed(1)}%`);
    }
    return {
      detected,
      coveragePercent: Math.round(coveragePercent * 10) / 10,
      metrics: { cells },
    };
  }

  async persistResult(
    nodeId: string,
    result: LeftoverResult,
    snapshotFilename: string,
    recordedAt?: Date,
  ): Promise<void> {
    await this.repo.create({
      nodeId,
      detected:         result.detected,
      coveragePercent:  result.coveragePercent ?? undefined,
      source:           'backend',
      snapshotFilename,
      metrics:          result.metrics,
      recordedAt:       recordedAt ?? new Date(),
    });
  }
}
