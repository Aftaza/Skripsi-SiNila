/**
 * Uji busa (Bab 6), sekali jalan dengan SATU susunan fisik:
 *   wadah air + busa sabun, TANPA ikan dan TANPA pelet, kamera Node 3 menghadap permukaan busa.
 *   F2-04  busa tanpa pelet   -> N snapshot leftover; harapan leftover_detected = false
 *   F1-04  busa tanpa ikan    -> burst appetite (frame sesuai pengaturan, default 180); harapan bukan TINGGI
 * F2-04 dijalankan dulu (cepat), lalu F1-04 (~3–5 menit).
 *
 * Burst dipicu lewat /control/appetite/burst-now, bukan sesi pakan: tidak ada pakan keluar
 * dan tidak terkena batas tunggu orkestrator 264 s. Hanya topik produksi yang dipakai,
 * jadi skrip berjalan dengan firmware Node 3 produksi maupun pengujian.
 * Inferensi leftover dinyalakan selama uji lalu DIKEMBALIKAN, termasuk saat Ctrl+C.
 *
 * Prasyarat: stack jalan, Node 3 online, tidak ada sesi pakan, cahaya cukup (snapshot gelap
 * dilewati backend sebagai 'night' dan tercatat di CSV).
 * Jalankan dari sinila-be/:  npx tsx firmware/pengujian/uji-f1-04-f2-04-busa.ts
 * Opsi: SNAPSHOT=3 (jumlah snapshot F2-04), BURST=1 (jumlah burst F1-04).
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import mqtt from 'mqtt';
import jwt from 'jsonwebtoken';

const API = process.env.UJI_API_URL || 'http://localhost/api';
const HOST = API.replace(/\/api\/?$/, '');
const N_SNAP = Number(process.env.SNAPSHOT || 3);
const N_BURST = Number(process.env.BURST || 1);
const DIR = path.join(__dirname, 'hasil');
const STAMP = new Date().toISOString().replace(/[:.]/g, '-');
const token = jwt.sign({ userId: 'uji-meja', email: 'uji@meja', role: 'operator' }, process.env.JWT_SECRET!, { expiresIn: '2h' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = () => new Date().toISOString();

async function api(method: string, p: string, body?: object) {
  const r = await fetch(API + p, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok || j.success === false) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(j)}`);
  return j;
}

function writeCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const f = path.join(DIR, `${name}-${STAMP}.csv`);
  fs.writeFileSync(f, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c] ?? '').join(','))].join('\n') + '\n');
  console.log('->', path.relative(process.cwd(), f));
}

const client = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USERNAME, password: process.env.MQTT_PASSWORD, connectTimeout: 10_000,
});
client.on('error', (e) => { console.error('[MQTT]', e.message); process.exit(1); });
const appetiteWaiters = new Map<string, (e: Record<string, any>) => void>();
client.on('message', (_t, buf) => {
  let e: Record<string, any>;
  try { e = JSON.parse(buf.toString()); } catch { return; }
  appetiteWaiters.get(e.session_id)?.(e);
});

// F2-04: satu snapshot -> tunggu baris snapshot baru -> tunggu hasil leftover di DB
async function snapshotLeftover(i: number) {
  const t0 = new Date();
  await api('POST', '/control/vision/snapshot', { nodeId: 'node3', inference_type: 'leftover' });
  let snap: Record<string, any> | undefined;
  for (let k = 0; k < 30 && !snap; k++) {
    await sleep(2_000);
    const list = (await api('GET', '/snapshot?nodeId=node3&limit=1')).data as Record<string, any>[];
    if (list[0] && new Date(list[0].uploadedAt) > t0) snap = list[0];
  }
  if (!snap) throw new Error(`snapshot ${i}: Node 3 tidak mengunggah dalam 60 s`);
  let lo: Record<string, any> | null = null;
  for (let k = 0; k < 15 && !lo; k++) {
    await sleep(1_000);
    lo = (await api('GET', `/snapshot/${snap.filename}/inference`)).data.leftover;
  }
  // Foto disimpan sebagai bukti untuk gambar di Bab 6 (non-fatal bila gagal).
  const foto = `f2-04-busa-${STAMP}-${i}.jpg`;
  await fetch(`${HOST}/uploads/snapshots/${snap.filename}`)
    .then(async (r) => r.ok && fs.writeFileSync(path.join(DIR, foto), Buffer.from(await r.arrayBuffer())))
    .catch(() => {});
  const cells: number[] = lo?.metrics?.cells ?? [];
  const skip = lo?.metrics?.skipReason ?? '';
  const row = {
    ke: i, jam_utc: snap.uploadedAt, snapshot: snap.filename, foto_lokal: foto,
    leftover_detected: lo ? lo.detected : 'TIDAK_ADA_HASIL', coverage_percent: lo?.coveragePercent ?? '',
    p_sel_maks: cells.length ? Math.max(...cells) : '', skip_reason: skip,
    sesuai_harapan: lo && !skip ? String(lo.detected === false) : 'TIDAK_DINILAI',
  };
  console.log(`  snapshot ${i}: detected=${row.leftover_detected} coverage=${row.coverage_percent}% p_sel_maks=${row.p_sel_maks} ${skip}`);
  if (skip === 'night') console.log('  !! snapshot terlalu gelap; tambah cahaya lalu ulangi');
  return row;
}

// F1-04: satu burst on-demand -> tunggu hasil di sinila/node3/cv/appetite
async function burst(i: number, tau: number) {
  const sid: string = (await api('POST', '/control/appetite/burst-now')).data.sessionId;
  const mulai = iso();
  console.log(`  burst ${i} (${sid}) berjalan...`);
  const e = await new Promise<Record<string, any> | null>((r) => {
    const t = setTimeout(() => { appetiteWaiters.delete(sid); r(null); }, 10 * 60_000);
    appetiteWaiters.set(sid, (x) => { clearTimeout(t); appetiteWaiters.delete(sid); r(x); });
  });
  const probs: number[] = Array.isArray(e?.probs) ? e!.probs : [];
  const row = {
    ke: i, session_id: sid, mulai_utc: mulai, selesai_utc: iso(),
    skor: e?.score ?? 'TIMEOUT_10_MENIT', confidence: e?.confidence ?? '', frame: probs.length,
    freq_di_atas_tau: probs.length ? (probs.filter((p) => p >= tau).length / probs.length).toFixed(3) : '',
    tau, p_maks: probs.length ? Math.max(...probs).toFixed(3) : '',
    p_rata: probs.length ? (probs.reduce((a, b) => a + b, 0) / probs.length).toFixed(3) : '',
    sesuai_harapan: e ? String(e.score !== 'TINGGI') : 'TIDAK_DINILAI',
  };
  console.log(`  => skor=${row.skor} freq=${row.freq_di_atas_tau} p_maks=${row.p_maks}`);
  if (probs.length) fs.writeFileSync(path.join(DIR, `f1-04-busa-probs-${STAMP}-${i}.txt`), probs.join('\n') + '\n');
  return row;
}

(async () => {
  await new Promise<void>((r) => client.on('connect', () => r()));
  client.subscribe('sinila/node3/cv/appetite');
  fs.mkdirSync(DIR, { recursive: true });

  const inf = (await api('GET', '/settings/inference')).data;
  const asal = { leftoverEnabled: inf.leftover.enabled as boolean }; // GET berbentuk {leftover:{enabled}}
  const restore = () => api('PUT', '/settings/inference', asal);
  process.on('SIGINT', async () => { await restore().catch(() => {}); process.exit(130); });
  await api('PUT', '/settings/inference', { leftoverEnabled: true });
  const fs_ = (await api('GET', '/feeding-settings')).data;
  console.log(`Inferensi leftover ON (asal: ${JSON.stringify(asal)}); appetite frames=${fs_.appetite.frames} tau=${fs_.appetite.tau}`);

  const snaps: Record<string, unknown>[] = [];
  const bursts: Record<string, unknown>[] = [];
  try {
    console.log(`\n[F2-04] busa tanpa pelet: ${N_SNAP} snapshot`);
    for (let i = 1; i <= N_SNAP; i++) { snaps.push(await snapshotLeftover(i)); await sleep(5_000); }
    console.log(`\n[F1-04] busa tanpa ikan: ${N_BURST} burst`);
    for (let i = 1; i <= N_BURST; i++) bursts.push(await burst(i, fs_.appetite.tau));
  } finally {
    await restore();
    console.log(`\nPengaturan inferensi dikembalikan: ${JSON.stringify(asal)}`);
    writeCsv('f2-04-busa-leftover', snaps);
    writeCsv('f1-04-busa-appetite', bursts);
    client.end();
  }
})().catch((e) => { console.error(e); process.exit(1); });
