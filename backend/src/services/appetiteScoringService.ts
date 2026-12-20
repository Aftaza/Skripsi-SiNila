/**
 * Replika PERSIS logika `TaskAppetite` (agregasi temporal) di
 * firmware/node3-camera/node3-camera/node3-camera.ino:485-494 — satu-satunya
 * sumber kebenaran dipakai baik untuk live scoring (mqttService) maupun sweep
 * kalibrasi (§6 PLAN Phase 7), supaya hasil sweep dijamin cocok dengan skor
 * yang tersimpan.
 *
 * freq  = #frame P(ikan) >= tau / N
 * score = freq >= freqHigh ? TINGGI : freq >= freqMed ? SEDANG : RENDAH
 * conf  = rata-rata P(ikan) frame positif; bila TIDAK ada frame positif,
 *         confidence = 1 - rata-rata P(ikan) seluruh frame (keyakinan "kosong")
 */
export type AppetiteScoreLabel = 'TINGGI' | 'SEDANG' | 'RENDAH';

export interface AppetiteScoreResult {
  score: AppetiteScoreLabel;
  confidence: number;
  freq: number;
}

export function scoreAppetite(
  probs: number[],
  tau: number,
  freqHigh: number,
  freqMed: number,
): AppetiteScoreResult {
  const valid = probs.length;
  if (valid === 0) {
    // Firmware tidak publish apa-apa bila 0 frame valid (node3-camera.ino:496-498).
    // Backend tetap butuh nilai aman untuk sweep/re-score — RENDAH, confidence 0.
    return { score: 'RENDAH', confidence: 0, freq: 0 };
  }

  let positive = 0;
  let sumPos = 0;
  let sumAll = 0;
  for (const p of probs) {
    sumAll += p;
    if (p >= tau) {
      positive++;
      sumPos += p;
    }
  }

  const freq = positive / valid;
  const score: AppetiteScoreLabel =
    freq >= freqHigh ? 'TINGGI' : freq >= freqMed ? 'SEDANG' : 'RENDAH';
  const confidence = positive > 0 ? sumPos / positive : 1 - sumAll / valid;

  return { score, confidence, freq };
}
