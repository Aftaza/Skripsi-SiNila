/**
 * Self-check appetiteScoringService — replika agregasi TaskAppetite firmware.
 * Jalankan: npx ts-node scripts/check-appetite-scoring.ts
 *
 * Kasus wajib (PLAN Phase 7 §6): burst hardware nyata 2026-07-28
 * (manual-1785214498564) — verdict TINGGI persis di ambang CV_FREQ_HIGH=0.60,
 * satu frame membalik verdict. Kalau ini gagal, agregasi backend menyimpang
 * dari firmware.
 */
import assert from 'node:assert';
import { scoreAppetite } from '../src/services/appetiteScoringService';

// -- Kasus wajib: burst hardware nyata --------------------------------------
{
  const probs = [0.195, 0.172, 0.410, 0.602, 0.492];
  const r = scoreAppetite(probs, 0.30, 0.60, 0.30);
  assert.equal(r.freq, 0.6, `freq harus 0.6, dapat ${r.freq}`);
  assert.equal(r.score, 'TINGGI', `score harus TINGGI, dapat ${r.score}`);
  assert.ok(
    Math.abs(r.confidence - 0.5013) < 0.0005,
    `confidence harus ~0.5013, dapat ${r.confidence}`,
  );
}

// -- Nol frame positif: confidence = 1 - rata-rata seluruh frame ------------
{
  const probs = [0.05, 0.10, 0.08];
  const r = scoreAppetite(probs, 0.30, 0.60, 0.30);
  assert.equal(r.freq, 0, 'tanpa frame positif, freq harus 0');
  assert.equal(r.score, 'RENDAH');
  const expectedConf = 1 - (0.05 + 0.10 + 0.08) / 3;
  assert.ok(Math.abs(r.confidence - expectedConf) < 1e-9);
}

// -- Semua frame positif: confidence = rata-rata semua ----------------------
{
  const probs = [0.9, 0.95, 0.8];
  const r = scoreAppetite(probs, 0.30, 0.60, 0.30);
  assert.equal(r.freq, 1);
  assert.equal(r.score, 'TINGGI');
  assert.ok(Math.abs(r.confidence - (0.9 + 0.95 + 0.8) / 3) < 1e-9);
}

// -- Band SEDANG ---------------------------------------------------------
{
  // freq = 2/5 = 0.4 -> freqMed(0.30) <= freq < freqHigh(0.60) -> SEDANG
  const probs = [0.5, 0.5, 0.1, 0.1, 0.1];
  const r = scoreAppetite(probs, 0.30, 0.60, 0.30);
  assert.equal(r.freq, 0.4);
  assert.equal(r.score, 'SEDANG');
}

// -- Array kosong: tidak boleh crash (probs hilang dari payload lama) -------
{
  const r = scoreAppetite([], 0.30, 0.60, 0.30);
  assert.equal(r.score, 'RENDAH');
  assert.equal(r.confidence, 0);
  assert.equal(r.freq, 0);
}

console.log('OK — appetiteScoringService cocok dengan agregasi TaskAppetite firmware');
