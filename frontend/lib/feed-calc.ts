// Rumus turunan untuk kartu panduan Pengaturan. Dipisah dari komponen supaya
// bisa diuji tanpa React — lihat __feed-calc.check.ts.
//
// Catatan penting: backend MENYIMPAN feedingRatePercent tapi tidak pernah
// memakainya menghitung apa pun (cycleService.ts:110 hanya persist). Rantai
// "feeding rate -> dosis maks" yang dituntut draft skripsi Bab 5 ada di sini,
// dan hasilnya disalin manual ke Feeder > Inferensi > Loop Adaptif.

/** Resolusi timbangan digital yang diasumsikan prosedur kalibrasi (draft Bab 6, Tabel 6.7). */
export const SCALE_RESOLUTION_G = 0.1;

/**
 * Dosis maks per sesi = ransum per sesi / gram per dosis.
 * null = dispenser belum dikalibrasi atau durasi dosis nol — BUKAN "0 dosis".
 * Dibulatkan ke atas, minimal 1: sesi yang berjalan selalu mengeluarkan
 * setidaknya satu dosis, pembulatan ke bawah bisa menghasilkan sesi kosong.
 */
export function recommendedMaxDoses(
  perSessionG: number,
  doseDurationS: number,
  gramPerSecond: number,
): number | null {
  const gramPerDose = doseDurationS * gramPerSecond;
  if (gramPerDose <= 0 || perSessionG <= 0) return null;
  return Math.max(1, Math.ceil(perSessionG / gramPerDose));
}

export interface CalibrationStats {
  n: number;
  meanG: number;
  /** null saat n < 2 — simpangan baku sampel butuh minimal 2 ulangan. */
  sdG: number | null;
  cvPercent: number | null;
  gramPerSecond: number;
  /** Galat dari resolusi timbangan saja, sebelum ragam mekanis. Mengecil saat durasi test naik. */
  resolutionErrorGps: number;
}

/** Statistik ulangan kalibrasi. null = belum ada ulangan atau durasi tidak sah. */
export function calibrationStats(runsG: number[], durationS: number): CalibrationStats | null {
  if (runsG.length === 0 || durationS <= 0) return null;
  const n = runsG.length;
  const meanG = runsG.reduce((a, b) => a + b, 0) / n;
  // SD sampel (n-1), bukan populasi: ulangan ini sampel dari perilaku dispenser,
  // bukan seluruh populasi pengeluaran.
  const sdG = n > 1
    ? Math.sqrt(runsG.reduce((s, x) => s + (x - meanG) ** 2, 0) / (n - 1))
    : null;
  return {
    n,
    meanG,
    sdG,
    cvPercent: sdG != null && meanG > 0 ? (sdG / meanG) * 100 : null,
    gramPerSecond: meanG / durationS,
    resolutionErrorGps: SCALE_RESOLUTION_G / durationS,
  };
}

/** Total pakan untuk menaikkan biomassa sebesar gainG pada FCR target. null = input tak masuk akal. */
export function feedToTargetG(targetFcr: number, gainG: number): number | null {
  if (targetFcr <= 0 || gainG <= 0) return null;
  return targetFcr * gainG;
}

// ── Tabel feeding rate rujukan ─────────────────────────────────────────────
// Feeding rate menurun seiring membesarnya ikan; satu angka tetap sepanjang
// siklus pasti salah di salah satu ujungnya. Dua tabel di bawah dipilih karena
// kondisinya paling dekat dengan kolam bioflok tropis dan keduanya bisa dikutip.
//
// nila — FAO, "Feed and feeding of fish and shrimp" (ADCP/REP/87/26),
//   Appendix XIII Tabel 6: Oreochromis niloticus di tangki/karamba, 27-31 C,
//   pakan komersial 46% protein. Sumber asli: Pullin & Lowe-McConnell (1982).
//   Rentang "30 reducing to 20" dibaca sebagai turun dari batas atas ke batas
//   bawah DI DALAM kelas bobot itu.
// lele — FAO AFFRIS, North African Catfish (Clarias gariepinus) Tabel 9,
//   kolom 28 C. Sumber asli: Hogendoorn et al. (1983); Hecht, Uys & Britz (1988).
//   Tabel aslinya berdimensi suhu 16-32 C; 28 C dipakai karena mendekati suhu
//   kolam di Indonesia, dan itu juga puncak ransumnya.
export interface FeedingRateRow {
  /** Batas atas kelas bobot (gram/ekor), inklusif. */
  upToG: number;
  /** Feeding rate di awal kelas (%/hari) — turun ke minPercent menjelang batas atas. */
  maxPercent: number;
  minPercent: number;
}

export const FEEDING_RATE_TABLE: Record<'nila' | 'lele', FeedingRateRow[]> = {
  nila: [
    { upToG: 5, maxPercent: 30, minPercent: 20 },
    { upToG: 20, maxPercent: 14, minPercent: 12 },
    { upToG: 40, maxPercent: 7, minPercent: 6.5 },
    { upToG: 100, maxPercent: 6, minPercent: 4.5 },
    { upToG: 200, maxPercent: 4, minPercent: 2 },
    { upToG: 300, maxPercent: 1.8, minPercent: 1.5 },
  ],
  lele: [
    { upToG: 10, maxPercent: 10, minPercent: 10 },
    { upToG: 25, maxPercent: 7, minPercent: 7 },
    { upToG: 50, maxPercent: 5.5, minPercent: 5.5 },
    { upToG: 100, maxPercent: 4, minPercent: 4 },
    { upToG: 300, maxPercent: 3.5, minPercent: 3.5 },
    { upToG: 800, maxPercent: 3.1, minPercent: 3.1 },
  ],
};

export const FEEDING_RATE_SOURCE: Record<'nila' | 'lele', string> = {
  nila: 'FAO ADCP/REP/87/26 Lamp. XIII Tabel 6 (Pullin & Lowe-McConnell, 1982) — 27–31 °C, pakan 46% protein',
  lele: 'FAO AFFRIS Tabel 9, kolom 28 °C (Hogendoorn et al., 1983; Hecht, Uys & Britz, 1988)',
};

/**
 * Baris tabel yang memuat bobot ini. null = di luar rentang tabel (bobot <= 0
 * atau melewati baris terakhir) — jangan diekstrapolasi, tabelnya memang habis.
 */
export function feedingRateBand(fishType: 'nila' | 'lele', weightG: number): FeedingRateRow | null {
  if (!(weightG > 0)) return null;
  return FEEDING_RATE_TABLE[fishType].find((row) => weightG <= row.upToG) ?? null;
}
