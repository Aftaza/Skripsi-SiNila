// Check untuk lib/feed-calc.ts. Jalankan dari folder sinila/:
//   npx --no-install tsc lib/feed-calc.ts lib/__feed-calc.check.ts --outDir .check-out \
//     --module commonjs --target es2020 --strict --esModuleInterop --skipLibCheck
//   node .check-out/__feed-calc.check.js
import assert from 'node:assert/strict';
import {
  recommendedMaxDoses,
  calibrationStats,
  feedToTargetG,
  feedingRateBand,
  FEEDING_RATE_TABLE,
  SCALE_RESOLUTION_G,
} from './feed-calc';

const approx = (a: number, b: number, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) < eps, `harap ${b}, dapat ${a}`);

// ── recommendedMaxDoses ────────────────────────────────────────────────────
// 500 ekor x 10 g = 5.000 g biomassa, feeding rate 5% = 250 g/hari, 3 sesi = 83,3 g/sesi.
// Kalibrasi 4,5 g/s x dosis 3 s = 13,5 g/dosis -> 83,3/13,5 = 6,17 -> 7 dosis.
assert.equal(recommendedMaxDoses(250 / 3, 3, 4.5), 7);

// Dibulatkan KE ATAS: 6 dosis hanya menutup 81 g, kurang dari ransumnya.
assert.equal(recommendedMaxDoses(81.1, 3, 4.5), 7);
assert.equal(recommendedMaxDoses(81, 3, 4.5), 6, 'pas 6 x 13,5 = 81 tidak boleh naik jadi 7');

// Lantai 1 dosis: ransum sesi lebih kecil dari satu dosis tetap mengeluarkan satu dosis,
// pembulatan ke bawah akan menghasilkan sesi yang tidak pernah memberi pakan.
assert.equal(recommendedMaxDoses(5, 3, 4.5), 1);

// Belum dikalibrasi -> tidak diketahui, BUKAN 0 dosis.
assert.equal(recommendedMaxDoses(83, 3, 0), null, 'gramPerSecond 0 = belum dikalibrasi');
assert.equal(recommendedMaxDoses(83, 0, 4.5), null, 'durasi dosis 0 = tidak ada dosis yang bisa dihitung');
assert.equal(recommendedMaxDoses(0, 3, 4.5), null, 'ransum 0 = feeding rate/biomassa belum diisi');

// ── calibrationStats ───────────────────────────────────────────────────────
assert.equal(calibrationStats([], 10), null, 'belum ada ulangan');
assert.equal(calibrationStats([50], 0), null, 'durasi 0 tidak bisa dibagi');

// Satu ulangan: rata-rata ada, SD tidak (butuh minimal 2) — jangan laporkan SD 0,
// itu akan terbaca "dispenser sempurna konsisten" padahal belum diuji ulang.
const one = calibrationStats([50], 10)!;
assert.equal(one.n, 1);
approx(one.meanG, 50);
assert.equal(one.sdG, null);
assert.equal(one.cvPercent, null);
approx(one.gramPerSecond, 5);

// Tiga ulangan 49/50/51: mean 50, SD sampel = sqrt((1+0+1)/2) = 1, CV = 2%.
const three = calibrationStats([49, 50, 51], 10)!;
assert.equal(three.n, 3);
approx(three.meanG, 50);
approx(three.sdG!, 1);
approx(three.cvPercent!, 2);
approx(three.gramPerSecond, 5);

// SD sampel (n-1), bukan populasi: populasi akan memberi sqrt(2/3) = 0,8165.
assert.ok(three.sdG! > 0.9, 'pakai pembagi n-1, bukan n');

// Galat resolusi mengecil saat durasi test diperpanjang — alasan durasi >= 10 s dianjurkan.
approx(calibrationStats([50], 10)!.resolutionErrorGps, SCALE_RESOLUTION_G / 10);
assert.ok(
  calibrationStats([10], 2)!.resolutionErrorGps > calibrationStats([50], 10)!.resolutionErrorGps,
  'test pendek harus tampak lebih kasar',
);

// ── feedToTargetG ──────────────────────────────────────────────────────────
// 500 ekor panen 250 g (survival 100%) = 125.000 g, biomassa awal 5.000 g,
// gain 120.000 g, FCR target 1,4 -> 168.000 g = 168 kg pakan.
approx(feedToTargetG(1.4, 120_000)!, 168_000);
assert.equal(feedToTargetG(1.4, 0), null, 'tanpa pertambahan bobot, kebutuhan pakan tak terdefinisi');
assert.equal(feedToTargetG(0, 120_000), null, 'target FCR 0 tidak sah');

// ── feedingRateBand ────────────────────────────────────────────────────────
// Batas kelas inklusif: 40 g masih masuk kelas "20-40", bukan kelas berikutnya.
assert.equal(feedingRateBand('nila', 40)!.upToG, 40);
assert.equal(feedingRateBand('nila', 40.1)!.upToG, 100);

// Bobot awal khas benih tebar 10 g -> kelas 5-20 g, 14% turun ke 12%.
const nila10 = feedingRateBand('nila', 10)!;
assert.equal(nila10.maxPercent, 14);
assert.equal(nila10.minPercent, 12);

// Ukuran konsumsi 250 g -> kelas 200-300 g, sudah turun jauh ke 1,8-1,5%.
assert.equal(feedingRateBand('nila', 250)!.maxPercent, 1.8);

// Lele pada 28 C bernilai tunggal, bukan rentang.
const lele60 = feedingRateBand('lele', 60)!;
assert.equal(lele60.maxPercent, 4);
assert.equal(lele60.minPercent, 4);

// Di luar tabel -> null, JANGAN diekstrapolasi. Tabel nila habis di 300 g.
assert.equal(feedingRateBand('nila', 301), null);
assert.equal(feedingRateBand('lele', 801), null);
assert.equal(feedingRateBand('nila', 0), null, 'bobot belum diisi');
assert.equal(feedingRateBand('nila', -5), null);

// Tabel harus menaik menurut upToG, kalau tidak find() mengembalikan kelas yang keliru.
for (const fish of ['nila', 'lele'] as const) {
  const rows = FEEDING_RATE_TABLE[fish];
  rows.forEach((row, i) => {
    if (i > 0) assert.ok(row.upToG > rows[i - 1].upToG, `${fish}: upToG harus menaik`);
    assert.ok(row.maxPercent >= row.minPercent, `${fish}: maxPercent tidak boleh di bawah minPercent`);
  });
  // Feeding rate menurun seiring ukuran — inti dari keberadaan tabel ini.
  rows.forEach((row, i) => {
    if (i > 0) assert.ok(row.maxPercent <= rows[i - 1].maxPercent, `${fish}: rate harus menurun`);
  });
}

console.log('feed-calc: semua check lolos');
