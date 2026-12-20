import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import path from 'path';
import { WaterClarityRepository } from '../repositories/WaterClarityRepository';
import { WaterClarityResult } from '../types';
import { MODE_UJI } from '../utils/modeUji';

interface ClaritySettings {
  batasKeruh:  number;
  batasBersih: number;
  minCalm:     number;
}

const DEFAULT_SETTINGS: ClaritySettings = {
  batasKeruh:  35,
  batasBersih: 55,
  minCalm:     0.15,
};

const SPLASH_LUMA_THRESH = 220;
const MODEL_PATH = path.join(process.cwd(), 'models', 'clarity_model.onnx');

export class WaterClarityService {
  private session: ort.InferenceSession | null = null;

  constructor(private readonly repo: WaterClarityRepository) {}

  private async getSession(): Promise<ort.InferenceSession> {
    if (!this.session) {
      this.session = await ort.InferenceSession.create(MODEL_PATH);
    }
    return this.session;
  }

  async analyzeBuffer(
    uprightBuffer: Buffer,
    settings: Partial<ClaritySettings> = {},
  ): Promise<WaterClarityResult> {
    const tStart = performance.now();
    const cfg = { ...DEFAULT_SETTINGS, ...settings };

    const { data, info } = await sharp(uprightBuffer)
      .resize(320, 240, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const W = info.width, H = info.height, C = info.channels;
    const pixelCount = W * H;

    const lumas = new Float32Array(pixelCount);
    let sumLuma = 0;
    let brightCount = 0;
    let calmCount = 0;

    for (let i = 0; i < pixelCount; i++) {
      const r = data[i * C], g = data[i * C + 1], b = data[i * C + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumas[i] = luma;
      sumLuma += luma;
      if (luma > SPLASH_LUMA_THRESH) brightCount++;
      else calmCount++;
    }

    const meanLuma = sumLuma / pixelCount;
    const splashFraction = brightCount / pixelCount;
    const calmFraction = calmCount / pixelCount;

    if (meanLuma < 50) {
      return { status: null, clarityIndex: null, metrics: { meanLuma: Math.round(meanLuma), reason_night: 1 } };
    }

    if (calmFraction < cfg.minCalm) {
      return {
        status: null,
        clarityIndex: null,
        metrics: {
          calmFraction: Math.round(calmFraction * 1000) / 1000,
          splashFraction: Math.round(splashFraction * 1000) / 1000,
          reason_splash: 1,
        },
      };
    }

    const { data: tensorData } = await sharp(uprightBuffer)
      .resize(160, 160, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const floatData = Float32Array.from(tensorData);
    const tensor = new ort.Tensor('float32', floatData, [1, 160, 160, 3]);

    const session = await this.getSession();
    const tRun = performance.now();
    const results = await session.run({ image: tensor });
    const onnxMs = performance.now() - tRun;
    const pBersih = (results[session.outputNames[0]].data as Float32Array)[0];

    const clarityIndex = Math.max(0, Math.min(100, pBersih * 100));

    const last = await this.repo.findLatest('node3');
    const lastKotor = last?.status === 'KERUH';

    let status: 'BERSIH' | 'KERUH';
    if (!lastKotor && clarityIndex <= cfg.batasKeruh) {
      status = 'KERUH';
    } else if (lastKotor && clarityIndex >= cfg.batasBersih) {
      status = 'BERSIH';
    } else {
      status = lastKotor ? 'KERUH' : 'BERSIH';
    }

    const metrics: Record<string, number> = {
      clarityIndex:   Math.round(clarityIndex * 10) / 10,
      pBersih:        Math.round(pBersih * 10000) / 10000,
      meanLuma:       Math.round(meanLuma),
      calmFraction:   Math.round(calmFraction * 1000) / 1000,
      splashFraction: Math.round(splashFraction * 1000) / 1000,
    };

    if (MODE_UJI) {
      console.log(`[UJI backend] clarity total=${(performance.now() - tStart).toFixed(1)} ms ` +
                  `onnx=${onnxMs.toFixed(1)} ms hasil=${status} idx=${clarityIndex.toFixed(1)}`);
    }
    return { status, clarityIndex, metrics };
  }

  async persistResult(
    nodeId: string,
    result: WaterClarityResult,
    snapshotFilename: string,
    recordedAt?: Date,
  ): Promise<void> {
    if (!result.status) return;
    await this.repo.create({
      nodeId,
      status:           result.status,
      clarityIndex:     result.clarityIndex ?? undefined,
      snapshotFilename,
      metrics:          result.metrics,
      recordedAt:       recordedAt ?? new Date(),
    });
  }
}
