/**
 * Uji putus WiFi Node 3 (Bab 6): sekali jalan, dua skenario berurutan.
 *   A  F1-05/F4-05  WiFi diputus 15 dtk DI TENGAH burst appetite dosis 1
 *   B  NF1-01       WiFi diputus SEPANJANG satu sesi penuh
 * Firmware pengujian Node 3 menerima {"aksi":"WIFI_OFF","detik":N} di
 * sinila/test/node3/cmd lalu memutus WiFi tanpa MQTT DISCONNECT (broker melihat
 * putus mendadak + LWT), dan menyambung lagi sendiri setelah N detik.
 *
 * Selama uji: appetite.frames=20 (firmware uji ~1,5 s/frame; 180 frame melewati
 * batas tunggu orkestrator 264 s) dan henti dini adaptif ON. Keduanya DIKEMBALIKAN.
 * Bukti inferensi edge selama putus: log Serial USB (jalankan logger serial dulu).
 *
 * Jalankan dari sinila-be/: npx tsx firmware/pengujian/uji-nf1-wifi.ts
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import mqtt from 'mqtt';
import jwt from 'jsonwebtoken';

const API = process.env.UJI_API_URL || 'http://localhost/api';
const OUT = path.join(__dirname, 'hasil', `nf1-wifi-putus-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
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

const client = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USERNAME, password: process.env.MQTT_PASSWORD, connectTimeout: 10_000,
});
client.on('error', (e) => { console.error('[MQTT]', e.message); process.exit(1); });

const statusLog: string[] = [];
let onCvCommand: (() => void) | null = null;
client.on('message', (topic, buf) => {
  const s = buf.toString();
  if (topic === 'sinila/node3/status') { statusLog.push(`${iso()} ${s}`); console.log(`  [status] node3 ${s}`); }
  if (topic === 'sinila/node3/cv/command') onCvCommand?.();
});

function wifiOff(detik: number) {
  client.publish('sinila/test/node3/cmd', JSON.stringify({ aksi: 'WIFI_OFF', detik }), { qos: 1 });
  console.log(`  ${iso()} -> WIFI_OFF ${detik} s`);
  return iso();
}

async function waitSession(sid: string, maxMs: number) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    await sleep(5_000);
    const s = ((await api('GET', '/feeding-session?limit=10')).data as Record<string, any>[]).find((x) => x.sessionId === sid);
    if (s?.endedAt) return s;
  }
  throw new Error(`sesi ${sid} tidak selesai dalam ${maxMs / 60000} menit`);
}

// Status retained TIDAK dipakai: LWT sambungan lama bisa terbit SETELAH "online"
// sambungan baru (client ID baru tiap reconnect) sehingga retained = offline padahal
// node hidup. Bukti tersambung diambil dari log Serial USB (NODE3_SERIAL_LOG).
const SERIAL_LOG = process.env.NODE3_SERIAL_LOG!;
async function waitOnline(maxMs: number, sinceIso = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const hit = fs.readFileSync(SERIAL_LOG, 'utf8').split('\n')
      .find((l) => l.includes('[MQTT] Connected') && l.slice(0, 24) > sinceIso);
    if (hit) return hit.slice(0, 24);
    await sleep(1_000);
  }
  return '';
}

const rows: Record<string, unknown>[] = [];
function record(skenario: string, sid: string, tOff: string, wifiS: number, s: Record<string, any>) {
  const doses: Record<string, any>[] = s.metrics?.doses ?? [];
  rows.push({
    skenario, session_id: sid, wifi_off_utc: tOff, wifi_off_s: wifiS,
    mulai_utc: s.startedAt, selesai_utc: s.endedAt, stop_reason: s.stopReason, dosis: s.doseCount,
    appetite_per_dosis: doses.map((d) => (d.appetiteTimeout ? 'TIMEOUT' : d.appetiteScore ?? 'null')).join('|'),
  });
  console.log(`  => ${skenario}: stop_reason=${s.stopReason} dosis=${s.doseCount} appetite=${rows.at(-1)!.appetite_per_dosis}`);
}

(async () => {
  await new Promise<void>((r) => client.on('connect', () => r()));
  client.subscribe(['sinila/node3/status', 'sinila/node3/cv/command']);
  if (!(await waitOnline(60_000))) throw new Error('Node 3 tidak online');

  const st = (await api('GET', '/feeding-settings')).data;
  const asal = { frames: st.appetite.frames, stopEnabled: st.adaptiveFeeding.stopEnabled };
  const restore = () => api('PUT', '/feeding-settings', { appetite: { frames: asal.frames }, adaptiveFeeding: { stopEnabled: asal.stopEnabled } });
  process.on('SIGINT', async () => { await restore(); process.exit(130); });
  await api('PUT', '/feeding-settings', { appetite: { frames: 20 }, adaptiveFeeding: { stopEnabled: true } });
  console.log(`Pengaturan uji: frames 20, stopEnabled true (asal: ${JSON.stringify(asal)})`);

  try {
    // A: putus 15 s, 3 s setelah perintah burst dosis 1 dikirim orkestrator
    console.log('\n[A] F1-05/F4-05: putus WiFi 15 s di tengah burst dosis 1');
    let tOffA = '';
    const cvSeen = new Promise<void>((r) => { onCvCommand = () => { onCvCommand = null; r(); }; });
    const sidA: string = (await api('POST', '/control/feeding-session/start', { nodeId: 'node2' })).data.sessionId;
    await cvSeen; await sleep(3_000); tOffA = wifiOff(15);
    record('A_putus_15s_tengah_burst', sidA, tOffA, 15, await waitSession(sidA, 20 * 60_000));
    const backA = await waitOnline(120_000, tOffA);
    if (!backA) throw new Error('Node 3 tidak tersambung lagi setelah A');
    rows.at(-1)!.mqtt_tersambung_lagi_utc = backA;

    if (process.env.SKENARIO === 'A') return; // SKENARIO=A: ulang A saja
    // B: putus 660 s (> satu sesi penuh 3 x (120 + 56 + 20) = 588 s) sebelum sesi mulai
    console.log('\n[B] NF1-01: putus WiFi sepanjang satu sesi penuh (660 s)');
    const tOffB = wifiOff(660); await sleep(5_000);
    const sidB: string = (await api('POST', '/control/feeding-session/start', { nodeId: 'node2' })).data.sessionId;
    record('B_putus_sepanjang_sesi', sidB, tOffB, 660, await waitSession(sidB, 20 * 60_000));
    const backB = await waitOnline(12 * 60_000, tOffB);
    rows.at(-1)!.mqtt_tersambung_lagi_utc = backB || 'TIDAK';
    console.log(`  Node 3 tersambung lagi: ${backB || 'TIDAK'}`);
  } finally {
    await restore();
    console.log(`Pengaturan dikembalikan: ${JSON.stringify(asal)}`);
    if (rows.length) {
      const cols = Object.keys(rows[0]);
      fs.writeFileSync(OUT, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n');
      fs.writeFileSync(OUT.replace('.csv', '-status.txt'), statusLog.join('\n') + '\n');
      console.log('->', path.relative(process.cwd(), OUT));
    }
    client.end();
  }
})().catch((e) => { console.error(e); process.exit(1); });
