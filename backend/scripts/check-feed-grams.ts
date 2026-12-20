/**
 * Self-check konversi durasi dispense -> gram pakan (pembilang FCR).
 * Jalankan: npx tsx scripts/check-feed-grams.ts
 *
 * Yang dijaga: nilai yang TIDAK DIKETAHUI harus null, bukan 0. Angka 0 berarti
 * "diberi nol gram" — itu memalsukan FCR dan membuat penghematan pakan terbaca
 * 100%. null berarti "tidak tahu", dan halaman analitik menampilkannya "--".
 */
import assert from 'node:assert';
import { computeFeedGrams } from '../src/services/mqttService';

// 4,5 dipilih karena eksak di biner; 4,2 membuat 3 x GPS = 12.600000000000001
// dan asersi gagal karena float, bukan karena logikanya salah.
const GPS = 4.5; // gram/detik hasil kalibrasi dispenser

// Dispense normal: 3 detik x 4,5 g/detik.
assert.equal(computeFeedGrams('schedule', 3, GPS), 13.5, 'dispense jadwal harus terhitung');
assert.equal(computeFeedGrams('adaptive', 3, GPS), 13.5, 'dosis adaptif dihitung sama');
assert.equal(computeFeedGrams('manual', 5, GPS), 22.5,   'pakan manual ikut terhitung');

// Heartbeat 30 detik node2 memakai topic yang sama dengan konfirmasi dispense.
// Kalau ini terbaca sebagai pakan, ~2880 baris/hari akan mengembungkan pembilang.
assert.equal(computeFeedGrams(null, 3, GPS), null, 'heartbeat bukan pemberian pakan');

// Dispenser belum dikalibrasi: JANGAN tulis 0 -- FCR-nya jadi bohong.
assert.equal(computeFeedGrams('schedule', 3, 0), null, 'belum dikalibrasi = tidak diketahui');

// Dosis 'unconfirmed' dicatat tanpa durasi (node2 tak pernah balas konfirmasi).
assert.equal(computeFeedGrams('unconfirmed', null, GPS), null, 'tanpa durasi = tidak diketahui');

// Regresi paling berbahaya: durasi 0 detik itu FAKTA (servo tidak membuka),
// bukan ketidaktahuan. Harus 0 gram, bukan null -- kalau jadi null, dosis gagal
// akan hilang dari hitungan dan FCR terlihat lebih baik dari kenyataannya.
assert.equal(computeFeedGrams('schedule', 0, GPS), 0, 'durasi 0 = fakta nol gram, bukan null');

console.log('check-feed-grams: OK');
