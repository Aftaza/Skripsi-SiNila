import { AppetiteRepository } from '../repositories/AppetiteRepository';
import { scoreAppetite, AppetiteScoreLabel } from './appetiteScoringService';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

// Phase 7 (PLAN §1.2) — default grid sweep bila request tidak menyertakan grid.
const DEFAULT_TAU_GRID       = [0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50];
const DEFAULT_FREQ_HIGH_GRID = [0.50, 0.55, 0.60, 0.65, 0.70];
const DEFAULT_FREQ_MED_GRID  = [0.20, 0.25, 0.30, 0.35, 0.40];

const BANDS: AppetiteScoreLabel[] = ['RENDAH', 'SEDANG', 'TINGGI'];
const bandIndex = (b: AppetiteScoreLabel) => BANDS.indexOf(b);

// Macro-F1 atas 3 band ordinal (precision/recall 0 bila penyebut 0, bukan NaN).
function macroF1(actual: AppetiteScoreLabel[], predicted: AppetiteScoreLabel[]): number {
  let sum = 0;
  for (const band of BANDS) {
    let tp = 0, fp = 0, fn = 0;
    for (let i = 0; i < actual.length; i++) {
      if (predicted[i] === band && actual[i] === band) tp++;
      else if (predicted[i] === band) fp++;
      else if (actual[i] === band) fn++;
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall    = tp + fn > 0 ? tp / (tp + fn) : 0;
    sum += precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  }
  return sum / BANDS.length;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

interface SweepGrid {
  tau?: number[];
  freqHigh?: number[];
  freqMed?: number[];
}

interface SweepRow {
  tau: number;
  freqHigh: number;
  freqMed: number;
  macroF1: number;
  exactAcc: number;
  adjacentAcc: number;
}

export class AppetiteService {
  constructor(private readonly repository: AppetiteRepository) {}

  async getHistory(filters: QueryFilters) {
    return this.repository.findMany(filters);
  }

  async getLatest(nodeId: string) {
    const data = await this.repository.findLatestByNode(nodeId);
    if (!data) {
      const error = new Error(`No appetite data found for node: ${nodeId}`) as Error & { statusCode: number };
      error.statusCode = 404;
      throw error;
    }
    return data;
  }

  async getBursts(filters: { page: number; limit: number; labeled?: boolean }) {
    return this.repository.findBursts(filters);
  }

  async labelBurst(id: string, label: AppetiteScoreLabel | null) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      const err = new Error(`Burst ${id} tidak ditemukan`) as Error & { statusCode: number };
      err.statusCode = 404;
      throw err;
    }
    return this.repository.updateLabel(id, label);
  }

  // Satu sumber kebenaran dengan live scoring (mqttService): sama-sama pakai
  // scoreAppetite, jadi hasil sweep dijamin cocok dengan skor tersimpan.
  async sweep(grid?: SweepGrid) {
    const tauGrid      = grid?.tau ?? DEFAULT_TAU_GRID;
    const freqHighGrid = grid?.freqHigh ?? DEFAULT_FREQ_HIGH_GRID;
    const freqMedGrid  = grid?.freqMed ?? DEFAULT_FREQ_MED_GRID;

    const labeled = await this.repository.findLabeledForSweep();
    const nLabeled = labeled.length;
    if (nLabeled === 0) {
      const err = new Error('Tidak ada burst berlabel dengan probs tersimpan untuk sweep') as Error & { statusCode: number };
      err.statusCode = 400;
      throw err;
    }
    const actual = labeled.map((b) => b.label as AppetiteScoreLabel);

    const rows: SweepRow[] = [];
    for (const tau of tauGrid) {
      for (const freqHigh of freqHighGrid) {
        for (const freqMed of freqMedGrid) {
          if (!(freqMed < freqHigh)) continue; // invarian §1.1, kombinasi tak masuk akal dilewati
          const predicted = labeled.map((b) => scoreAppetite(b.probs, tau, freqHigh, freqMed).score);
          const correct = predicted.filter((p, i) => p === actual[i]).length;
          const adjacent = predicted.filter((p, i) => Math.abs(bandIndex(p) - bandIndex(actual[i])) <= 1).length;
          rows.push({
            tau, freqHigh, freqMed,
            macroF1:     round4(macroF1(actual, predicted)),
            exactAcc:    round4(correct / nLabeled),
            adjacentAcc: round4(adjacent / nLabeled),
          });
        }
      }
    }

    if (rows.length === 0) {
      const err = new Error('Grid tidak menghasilkan kombinasi valid (freqMed harus < freqHigh)') as Error & { statusCode: number };
      err.statusCode = 400;
      throw err;
    }

    const best = rows.reduce((a, b) => {
      if (b.macroF1 !== a.macroF1) return b.macroF1 > a.macroF1 ? b : a;
      return b.adjacentAcc > a.adjacentAcc ? b : a; // pemutus: band ordinal (PLAN §1.2)
    });

    return { nLabeled, best, grid: rows };
  }
}
