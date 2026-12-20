/**
 * Self-check deteksi dispense vs heartbeat node2.
 * Jalankan: npx tsx scripts/check-feed-event.ts
 *
 * Yang dijaga: heartbeat 30 detik TIDAK boleh terbaca sebagai pemberian pakan,
 * dan dispense pertama setelah node reboot TIDAK boleh hilang.
 */
import assert from 'node:assert';
import { isDispense } from '../src/services/mqttService';

// Heartbeat: counter tidak berubah — inilah 2880 baris/hari yang dulu tercatat
// sebagai "pemberian pakan" padahal feeder tidak pernah jalan.
assert.equal(isDispense(5, 5), false, 'heartbeat tidak boleh jadi event');

// Dispense normal.
assert.equal(isDispense(5, 6), true, 'counter naik = dispense');

// Backend sempat offline, 2 dispense terlewat: tetap terdeteksi sebagai event.
assert.equal(isDispense(5, 7), true, 'lompatan counter tetap event');

// Node reboot: counter reset ke 0. Ini BUKAN dispense.
assert.equal(isDispense(5, 0), false, 'reboot bukan dispense');

// Dispense pertama setelah reboot — regresi paling berbahaya: kalau dibandingkan
// dengan counter sebelum reboot (5), event nyata ini akan hilang diam-diam.
assert.equal(isDispense(0, 1), true, 'dispense pertama pasca-reboot harus terdeteksi');

// Pesan pertama yang pernah diterima: belum ada pembanding, jangan mengarang event.
assert.equal(isDispense(null, 3), false, 'tanpa baris sebelumnya tidak boleh jadi event');

// Firmware lama / payload tanpa feed_amount.
assert.equal(isDispense(5, null), false, 'tanpa counter tidak boleh jadi event');

console.log('OK — deteksi dispense vs heartbeat lolos semua kasus');
