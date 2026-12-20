// WIB = UTC+7 tetap (tanpa DST) — satu tempat dipakai scheduler (window jam)
// DAN batas hari untuk dominansi kekeruhan (PLAN Phase 6 §0.7).
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function wibNow(): { hh: number; mm: number } {
  const wib = new Date(Date.now() + WIB_OFFSET_MS);
  return { hh: wib.getUTCHours(), mm: wib.getUTCMinutes() };
}

// Tanggal WIB (YYYY-MM-DD) dari sebuah instant UTC. Dipakai untuk mengelompokkan
// baris per hari kalender lokal — pakan pagi 06:00 WIB adalah 23:00 UTC hari
// SEBELUMNYA, jadi mengelompokkan pakai toISOString() menggeser dosis pagi ke
// hari yang salah di grafik pakan harian (Phase 9).
export function wibDayStr(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

// Rentang [00:00, 24:00) WIB "hari ini" (atau `date`), dinyatakan sebagai UTC —
// dipakai untuk query rentang tanggal di DB (recordedAt tersimpan UTC).
export function wibDayRangeUtc(date: Date = new Date()): { startUtc: Date; endUtc: Date; dayStr: string } {
  const dayStr = wibDayStr(date);
  const startUtc = new Date(Date.parse(`${dayStr}T00:00:00.000Z`) - WIB_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc, dayStr };
}
