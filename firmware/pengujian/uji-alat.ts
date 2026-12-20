/**
 * Pengukur uji meja (RM2 + latensi feeder) untuk firmware ketiga node dengan MODE_UJI (config.h) menyala.
 * Mengirim perintah MQTT ber-"uji_id", menunggu event balasan node di
 * sinila/test/<node>/uji, lalu menulis CSV ke firmware/pengujian/hasil/.
 *
 * Jalankan dari sinila-be/ (memakai node_modules & .env backend):
 *   npx tsx firmware/pengujian/uji-alat.ts valve     [N=10]   Seg 2: perintah -> relay kuras buka/tutup
 *   npx tsx firmware/pengujian/uji-alat.ts autodrain          Seg 3: satu siklus kuras->isi otomatis
 *   npx tsx firmware/pengujian/uji-alat.ts snapshot  [N=10]   Seg 1: capture + upload Node 3
 *   npx tsx firmware/pengujian/uji-alat.ts feed      [N=10]   Seg 5: perintah pakan -> servo Node 2
 *   npx tsx firmware/pengujian/uji-alat.ts appetite  [N=3] [frames=20]  Seg 5: burst CV Node 3
 *   npx tsx firmware/pengujian/uji-alat.ts listen             catat semua event (mis. saat uji dashboard)
 * Env: MQTT_URL (default mqtt://localhost:1883), MQTT_USERNAME, MQTT_PASSWORD.
 *
 * Satu jam: semua t_* di event adalah millis() NODE, waktu kirim/terima adalah jam
 * laptop ini. Keduanya tidak pernah dikurangkan satu sama lain. Latensi jaringan
 * satu arah ditaksir = (RTT - (t_pub - t_src)) / 2, asumsi jalur pergi ~= pulang.
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import mqtt from 'mqtt';

type Ev = Record<string, any>;
const [mode = 'listen', a1, a2] = process.argv.slice(2);
const OUT_DIR = path.join(__dirname, 'hasil');

const client = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USERNAME,
  password: process.env.MQTT_PASSWORD,
  connectTimeout: 10_000,
});
client.on('error', (e) => { console.error('[MQTT] error:', e.message); process.exit(1); });

const now = () => performance.now();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Event masuk: disimpan per kunci "<aksi>:<uji_id>" untuk ditunggu, plus callback listen.
const waiters = new Map<string, (e: Ev) => void>();
let onAny: ((e: Ev) => void) | null = null;
client.on('message', (topic, buf) => {
  const tHost = now();
  let e: Ev;
  try { e = JSON.parse(buf.toString()); } catch { return; }
  e._topic = topic; e._t_host = tHost;
  onAny?.(e);
  const w = waiters.get(`${e.aksi}:${e.uji_id}`);
  if (w) { waiters.delete(`${e.aksi}:${e.uji_id}`); w(e); }
});

function waitEv(aksi: string, id: number, timeoutMs: number): Promise<Ev | null> {
  return new Promise((resolve) => {
    const key = `${aksi}:${id}`;
    const t = setTimeout(() => { waiters.delete(key); resolve(null); }, timeoutMs);
    waiters.set(key, (e) => { clearTimeout(t); resolve(e); });
  });
}

function pub(topic: string, payload: object) {
  client.publish(topic, JSON.stringify(payload), { qos: 1 });
  return now();
}

// Latensi jaringan satu arah dari RTT dikurangi waktu yang dihabiskan di node.
const oneWay = (tSend: number, e: Ev) => (e._t_host - tSend - (e.t_pub - e.t_src)) / 2;

function writeCsv(name: string, rows: Ev[]) {
  if (rows.length === 0) { console.log('Tidak ada baris untuk ditulis.'); return; }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const cols = Object.keys(rows[0]);
  const file = path.join(OUT_DIR, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
  fs.writeFileSync(file, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c] ?? '').join(','))].join('\n') + '\n');
  console.log(`CSV: ${path.relative(process.cwd(), file)}`);
}

function summary(rows: Ev[], cols: string[]) {
  for (const c of cols) {
    const v = rows.map((r) => Number(r[c])).filter(Number.isFinite);
    if (v.length === 0) continue;
    const mean = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, v.length - 1));
    console.log(`  ${c.padEnd(22)} n=${v.length}  rata2=${mean.toFixed(1)}  sd=${sd.toFixed(1)}  min=${Math.min(...v).toFixed(1)}  maks=${Math.max(...v).toFixed(1)}`);
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10;

// ── Seg 2: perintah valve -> relay (buka lalu tutup kuras, N kali) ────────────
async function valve(n: number) {
  const rows: Ev[] = [];
  for (let i = 1; i <= n; i++) {
    for (const [open, aksi] of [[true, 'KURAS_BUKA'], [false, 'KURAS_TUTUP']] as const) {
      const id = i * 10 + (open ? 1 : 2);
      const wait = waitEv(aksi, id, 10_000);
      const t0 = pub('sinila/node1/valve/command', { node_id: 'node1', open_isi: false, open_kuras: open, uji_id: id });
      const e = await wait;
      if (!e) { console.log(`#${i} ${aksi}: TIMEOUT (cek level di antara batas, node online, firmware pengujian)`); continue; }
      const ow = oneWay(t0, e), proc = e.t_act - e.t_src;
      rows.push({ percobaan: i, aksi, rtt_ms: r1(e._t_host - t0), mqtt_satu_arah_ms: r1(ow), proses_node_ms: proc, total_perintah_ke_relay_ms: r1(ow + proc), level_cm: e.level });
      console.log(`#${i} ${aksi.padEnd(11)} MQTT~${ow.toFixed(0)} ms + node ${proc} ms = ${(ow + proc).toFixed(0)} ms`);
      await sleep(2000);
    }
  }
  console.log('Ringkasan:'); summary(rows, ['mqtt_satu_arah_ms', 'proses_node_ms', 'total_perintah_ke_relay_ms']);
  writeCsv('seg2-valve', rows);
}

// ── Seg 3: satu siklus auto-drain, catat semua perubahan relay sampai isi tutup ──
async function autodrain() {
  const rows: Ev[] = [];
  const id = Date.now() % 1_000_000;
  let t0 = 0;
  const done = new Promise<void>((resolve) => {
    onAny = (e) => {
      if (e._topic !== 'sinila/test/node1/uji') return;
      const cutoff = (e.src === 'S' || e.src === 'I') && String(e.aksi).endsWith('TUTUP');
      const row: Ev = {
        jam_laptop: new Date().toISOString(), aksi: e.aksi, src: e.src,
        level_cm: r1(e.level), target_cm: e.target, galat_cm: cutoff ? r1(Math.abs(e.level - e.target)) : '',
        t_proses_node_ms: e.t_act - e.t_src,
        mqtt_satu_arah_ms: e.uji_id === id ? r1(oneWay(t0, e)) : '',
      };
      rows.push(row);
      console.log(`${row.jam_laptop}  ${e.aksi.padEnd(11)} src=${e.src} level=${row.level_cm} cm` +
        (cutoff ? `  target=${e.target}  galat=${row.galat_cm} cm  T_cutoff=${row.t_proses_node_ms} ms` : `  T=${row.t_proses_node_ms} ms`));
      if (e.aksi === 'ISI_TUTUP') resolve();
    };
  });
  console.log('Mode node1 di-set AUTO, lalu auto_drain:true dikirim. Geser penghalang sesuai README (Ctrl+C untuk berhenti).');
  pub('sinila/node1/mode/command', { node_id: 'node1', mode: 'AUTO' });
  await sleep(500);
  t0 = pub('sinila/node1/valve/command', { node_id: 'node1', open_isi: false, open_kuras: false, auto_drain: true, uji_id: id });
  process.on('SIGINT', () => { writeCsv('seg3-autodrain', rows); process.exit(0); });
  await done;
  writeCsv('seg3-autodrain', rows);
}

// ── Seg 1: snapshot Node 3 (capture + upload) ────────────────────────────────
async function snapshot(n: number) {
  const rows: Ev[] = [];
  for (let i = 1; i <= n; i++) {
    const wait = waitEv('SNAPSHOT', i, 30_000);
    const t0 = pub('sinila/node3/snapshot/command', { node_id: 'node3', session_id: `uji-${i}`, uji_id: i });
    const e = await wait;
    if (!e) { console.log(`#${i}: TIMEOUT`); continue; }
    const ow = oneWay(t0, e);
    rows.push({ percobaan: i, ok: e.ok, jpeg_bytes: e.jpeg_bytes, ir: e.ir, mqtt_satu_arah_ms: r1(ow), antre_ms: e.antre_ms, capture_ms: e.capture_ms, upload_ms: e.upload_ms, total_perintah_ke_upload_ms: r1(ow + e.t_pub - e.t_src) });
    console.log(`#${i} capture=${e.capture_ms} ms upload=${e.upload_ms} ms (${e.jpeg_bytes} B) ok=${e.ok}`);
    await sleep(3000); // >= 2 dtk jeda termal IR LED (SRS 6.5)
  }
  console.log('Ringkasan:'); summary(rows, ['mqtt_satu_arah_ms', 'capture_ms', 'upload_ms', 'total_perintah_ke_upload_ms']);
  writeCsv('seg1-snapshot', rows);
}

// ── Seg 5a: perintah pakan -> servo Node 2 ───────────────────────────────────
async function feed(n: number) {
  const rows: Ev[] = [];
  for (let i = 1; i <= n; i++) {
    const wait = waitEv('FEED', i, 90_000);
    const t0 = pub('sinila/node2/feed/command', { node_id: 'node2', manual_feed: true, uji_id: i });
    const e = await wait;
    if (!e) { console.log(`#${i}: TIMEOUT (feed manual butuh NTP tersinkron di node2)`); continue; }
    const ow = oneWay(t0, e);
    rows.push({ percobaan: i, mqtt_satu_arah_ms: r1(ow), antre_tick_ms: e.t_tick - e.t_src, node_ke_servo_ms: e.t_servo_open - e.t_src, total_perintah_ke_servo_ms: r1(ow + e.t_servo_open - e.t_src), tahan_ms: e.t_servo_close - e.t_servo_open, total_dosis_ms: e.t_done - e.t_src });
    console.log(`#${i} MQTT~${ow.toFixed(0)} ms + node ${e.t_servo_open - e.t_src} ms (antre tick ${e.t_tick - e.t_src} ms) -> servo buka`);
    await sleep(3000);
  }
  console.log('Ringkasan:'); summary(rows, ['mqtt_satu_arah_ms', 'antre_tick_ms', 'node_ke_servo_ms', 'total_perintah_ke_servo_ms', 'tahan_ms']);
  writeCsv('seg5-feed', rows);
}

// ── Seg 5b: burst appetite Node 3 (TFLite Micro on-device) ───────────────────
async function appetite(n: number, frames: number) {
  const rows: Ev[] = [];
  for (let i = 1; i <= n; i++) {
    const wait = waitEv('APPETITE', i, frames * 5000 + 60_000);
    // session_id kosong: firmware tidak mengirimnya -> backend tidak mengaitkan ke sesi pakan.
    const t0 = pub('sinila/node3/cv/command', { node_id: 'node3', phase: 'appetite', session_id: '', frames, interval_ms: 0, uji_id: i });
    console.log(`#${i} burst ${frames} frame dikirim, menunggu...`);
    const e = await wait;
    if (!e) { console.log(`#${i}: TIMEOUT`); continue; }
    const ow = oneWay(t0, e);
    rows.push({ percobaan: i, frames: e.frames, skor: e.score, mqtt_satu_arah_ms: r1(ow), reinit_kamera_ms: e.reinit_ms, capture_rata2_ms: e.capture_avg_ms, preprocess_rata2_ms: e.preprocess_avg_ms, invoke_rata2_ms: e.invoke_avg_ms, invoke_maks_ms: e.invoke_max_ms, perintah_ke_frame1_ms: e.first_frame_ms, total_burst_ms: e.total_ms });
    console.log(`#${i} invoke rata2=${e.invoke_avg_ms} ms, total burst=${e.total_ms} ms, skor=${e.score}`);
    await sleep(5000);
  }
  console.log('Ringkasan:'); summary(rows, ['mqtt_satu_arah_ms', 'reinit_kamera_ms', 'capture_rata2_ms', 'preprocess_rata2_ms', 'invoke_rata2_ms', 'perintah_ke_frame1_ms', 'total_burst_ms']);
  writeCsv('seg5-appetite', rows);
}

async function listen() {
  const rows: Ev[] = [];
  onAny = (e) => {
    const { _topic, _t_host, ...rest } = e;
    rows.push({ jam_laptop: new Date().toISOString(), topic: _topic, json: JSON.stringify(rest).replace(/,/g, ';') });
    console.log(new Date().toISOString(), _topic, JSON.stringify(rest));
  };
  console.log('Mendengarkan sinila/test/+/uji ... Ctrl+C untuk simpan CSV.');
  process.on('SIGINT', () => { writeCsv('listen', rows); process.exit(0); });
  await new Promise(() => {});
}

client.on('connect', async () => {
  client.subscribe('sinila/test/+/uji', { qos: 1 }, async (err) => {
    if (err) { console.error('Subscribe gagal:', err.message); process.exit(1); }
    switch (mode) {
      case 'valve':     await valve(Number(a1) || 10); break;
      case 'autodrain': await autodrain(); break;
      case 'snapshot':  await snapshot(Number(a1) || 10); break;
      case 'feed':      await feed(Number(a1) || 10); break;
      case 'appetite':  await appetite(Number(a1) || 3, Number(a2) || 20); break;
      case 'listen':    await listen(); break;
      default: console.error(`Mode tidak dikenal: ${mode}`); process.exit(1);
    }
    client.end();
  });
});
