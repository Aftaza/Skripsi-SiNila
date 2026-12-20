/**
 * Self-check deteksi transisi log aktuator (Phase 8, PLAN §4 W-BE).
 * Jalankan: npx tsx scripts/check-actuator-transitions.ts
 *
 * Yang dijaga: log aktuator adalah turunan RIWAYAT STATE (LAG di SQL), bukan command
 * log — fungsi ini hanya mengekspansi baris {curr,prev} hasil LAG jadi transisi per
 * aktuator, jadi harus benar untuk: tidak ada perubahan, baris pertama (tanpa histori),
 * dan dua aktuator berubah bersamaan di baris yang sama (urutan tetap harus dijaga).
 */
import assert from 'node:assert';
import { expandActuatorTransitions, ActuatorDiffRow } from '../src/repositories/WaterQualityRepository';

const baseRow: ActuatorDiffRow = {
  recordedAt:     new Date('2026-07-29T00:00:00.000Z'),
  waterMode:      'AUTO',
  waterLevel:     55,
  drainSeq:       'IDLE',
  valveIsiCurr:   false,
  valveIsiPrev:   false,
  valveKurasCurr: false,
  valveKurasPrev: false,
  pumpFillCurr:   false,
  pumpFillPrev:   false,
  pumpDrainCurr:  false,
  pumpDrainPrev:  false,
};

// Kasus 1: tidak ada perubahan sama sekali (curr === prev di semua kolom, semua baris).
{
  const rows = [baseRow, { ...baseRow, recordedAt: new Date('2026-07-29T00:00:28.800Z') }];
  const out = expandActuatorTransitions(rows);
  assert.equal(out.length, 0, 'tanpa perubahan tidak boleh menghasilkan transisi');
}

// Kasus 2: baris pertama, tidak ada baris sebelumnya (prev = null dari LAG), curr = true.
{
  const row: ActuatorDiffRow = {
    ...baseRow,
    valveKurasCurr: true,
    valveKurasPrev: null, // LAG() pada baris pertama selalu NULL
  };
  const out = expandActuatorTransitions([row]);
  assert.equal(out.length, 1, 'perubahan di baris pertama (tanpa histori) harus terdeteksi');
  assert.equal(out[0].actuator, 'valve_kuras');
  assert.equal(out[0].toState, true);
}

// Kasus 2b: baris pertama tapi curr = null (kolom belum pernah terisi) -> jangan
// mengarang transisi ke state yang tidak diketahui.
{
  const row: ActuatorDiffRow = { ...baseRow, pumpFillCurr: null, pumpFillPrev: null };
  const out = expandActuatorTransitions([row]);
  assert.equal(out.length, 0, 'curr null tidak boleh jadi transisi');
}

// Kasus 2c: baris pertama dengan state awal OFF (prev null, curr false) -> bukan
// aktivitas, jangan muncul sebagai transisi OFF di log.
{
  const row: ActuatorDiffRow = { ...baseRow, valveIsiPrev: null, valveKurasPrev: null, pumpFillPrev: null, pumpDrainPrev: null };
  const out = expandActuatorTransitions([row]);
  assert.equal(out.length, 0, 'state awal OFF tidak boleh jadi transisi');
}

// Kasus 3: dua aktuator berubah di baris yang sama -> 2 transisi, urutan tetap
// valve_isi -> valve_kuras -> pump_fill -> pump_drain, recordedAt identik.
{
  const row: ActuatorDiffRow = {
    ...baseRow,
    valveIsiCurr:  true,
    valveIsiPrev:  false,
    pumpDrainCurr: true,
    pumpDrainPrev: false,
  };
  const out = expandActuatorTransitions([row]);
  assert.equal(out.length, 2, 'dua aktuator berubah di baris yang sama harus jadi 2 transisi');
  assert.equal(out[0].actuator, 'valve_isi', 'urutan emisi harus valve_isi dulu');
  assert.equal(out[1].actuator, 'pump_drain');
  assert.equal(out[0].recordedAt, out[1].recordedAt, 'recordedAt kedua transisi identik');
}

// Kasus 4: sequence realistis kuras->isi lintas beberapa baris, jumlah & urutan
// transisi harus persis mengikuti perubahan state, tak lebih tak kurang.
{
  const t = (s: number) => new Date(2026, 6, 29, 0, 0, s);
  const rows: ActuatorDiffRow[] = [
    { ...baseRow, recordedAt: t(0),  valveKurasCurr: true,  valveKurasPrev: false, drainSeq: 'DRAINING' },
    { ...baseRow, recordedAt: t(29), valveKurasCurr: true,  valveKurasPrev: true,  drainSeq: 'DRAINING' }, // tak berubah
    { ...baseRow, recordedAt: t(58), valveKurasCurr: false, valveKurasPrev: true,  valveIsiCurr: true, valveIsiPrev: false, drainSeq: 'FILLING' },
    { ...baseRow, recordedAt: t(87), valveIsiCurr: false, valveIsiPrev: true, drainSeq: 'IDLE' },
  ];
  const out = expandActuatorTransitions(rows);
  assert.equal(out.length, 4, 'harus persis 4 transisi untuk siklus kuras->isi ini');
  // Baris ke-3 mengubah DUA aktuator sekaligus (kuras tutup, isi buka) -> dalam baris
  // itu urutan emisi ikut ACTUATOR_FIELDS (valve_isi sebelum valve_kuras), bukan urutan
  // "logis" siklus fisik. Ini kasus tepi yang sama dengan "dua aktuator di baris sama" di atas.
  assert.deepEqual(
    out.map((o) => [o.actuator, o.toState]),
    [
      ['valve_kuras', true],
      ['valve_isi', true],
      ['valve_kuras', false],
      ['valve_isi', false],
    ],
  );
}

console.log('OK — deteksi transisi log aktuator lolos semua kasus');
