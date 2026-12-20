/**
 * Satu kali jalan untuk dua kasus uji (Bab 6):
 *   F4-06  kamera ditutup total -> sesi tetap berhenti, tidak melewati dosis_maks
 *   NF3-01 memori Node 3 (heap internal & PSRAM terendah) selama burst inferensi + WiFi aktif
 *
 * Prasyarat: lensa Node 3 DITUTUP rapat; Node 3 memakai firmware pengujian yang
 * mencetak heap_min/psram_min di event APPETITE (sinila/test/node3/uji).
 * Sakelar henti dini adaptif dinyalakan selama uji (kamera baru berpengaruh di mode
 * adaptif) lalu DIKEMBALIKAN ke nilai semula, termasuk bila skrip dihentikan Ctrl+C.
 *
 * Jalankan dari sinila-be/: npx tsx firmware/pengujian/uji-f4-06-nf3.ts
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import mqtt from 'mqtt';
import jwt from 'jsonwebtoken';

const API = process.env.UJI_API_URL || 'http://localhost/api';
const OUT_DIR = path.join(__dirname, 'hasil');
const STAMP = new Date().toISOString().replace(/[:.]/g, '-');
const TIMEOUT_MS = 40 * 60_000;
const token = jwt.sign({ userId: 'uji-meja', email: 'uji@meja', role: 'operator' }, process.env.JWT_SECRET!, { expiresIn: '2h' });

async function api(method: string, p: string, body?: object) {
  const r = await fetch(API + p, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok || j.success === false) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(j)}`);
  return j;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = () => new Date().toISOString();

type Burst = Record<string, string | number>;
const bursts: Burst[] = [];
const appetites: { jam: string; score: string; conf: number; p_maks: number; p_rata: number }[] = [];
const kejadian: string[] = [];
let lastUptime = -1;

const client = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USERNAME, password: process.env.MQTT_PASSWORD, connectTimeout: 10_000,
});
client.on('error', (e) => { console.error('[MQTT]', e.message); process.exit(1); });
client.on('message', (topic, buf) => {
  const s = buf.toString();
  if (topic === 'sinila/test/node3/log') {
    if (/booting|reset reason/i.test(s)) { kejadian.push(`${iso()} REBOOT: ${s.trim()}`); console.log('!! Node 3 reboot:', s.trim()); }
    return;
  }
  if (topic === 'sinila/node3/status') {
    if (s === 'offline') { kejadian.push(`${iso()} node3 offline (LWT)`); console.log('!! Node 3 offline'); }
    return;
  }
  let e: Record<string, any>;
  try { e = JSON.parse(s); } catch { return; }
  if (topic === 'sinila/test/node3/uji' && e.aksi === 'APPETITE') {
    if (lastUptime >= 0 && e.uptime_s < lastUptime) kejadian.push(`${iso()} uptime turun ${lastUptime} -> ${e.uptime_s} s (reboot)`);
    lastUptime = e.uptime_s;
    bursts.push({
      jam: iso(), frames: e.frames, skor: e.score, invoke_rata2_ms: e.invoke_avg_ms, total_burst_ms: e.total_ms,
      heap_min_B: e.heap_min, psram_min_B: e.psram_min, heap_total_B: e.heap_total, psram_total_B: e.psram_total,
      heap_watermark_B: e.heap_wm, psram_watermark_B: e.psram_wm, uptime_s: e.uptime_s,
    });
    console.log(`  burst ${bursts.length}: ${e.frames} frame skor=${e.score} heap_min=${e.heap_min} B psram_min=${e.psram_min} B`);
  }
  if (topic === 'sinila/node3/cv/appetite') {
    const probs: number[] = Array.isArray(e.probs) ? e.probs : [];
    appetites.push({
      jam: iso(), score: e.score, conf: e.confidence,
      p_maks: probs.length ? Math.max(...probs) : NaN,
      p_rata: probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : NaN,
    });
  }
});

function writeCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const f = path.join(OUT_DIR, `${name}-${STAMP}.csv`);
  fs.writeFileSync(f, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n');
  console.log('->', path.relative(process.cwd(), f));
}

let restore: (() => Promise<void>) | null = null;
process.on('SIGINT', async () => { console.log('\nDihentikan, mengembalikan pengaturan...'); await restore?.(); process.exit(130); });

(async () => {
  await new Promise<void>((r) => client.on('connect', () => r()));
  client.subscribe(['sinila/test/node3/uji', 'sinila/test/node3/log', 'sinila/node3/cv/appetite', 'sinila/node3/status']);

  const settings = (await api('GET', '/feeding-settings')).data;
  const af = settings.adaptiveFeeding;
  const dosisMaksG = af.maxDoses * af.doseDurationS * settings.dispenser.gramPerSecond;
  console.log(`Pengaturan: maxDoses=${af.maxDoses}, dosis ${af.doseDurationS} s, jeda ${af.doseGapS} s, frames=${settings.appetite.frames}, stopEnabled=${af.stopEnabled}`);
  restore = async () => { await api('PUT', '/feeding-settings', { adaptiveFeeding: { stopEnabled: af.stopEnabled } }); };
  await api('PUT', '/feeding-settings', { adaptiveFeeding: { stopEnabled: true } });

  try {
    const sid: string = (await api('POST', '/control/feeding-session/start', { nodeId: 'node2' })).data.sessionId;
    const t0 = Date.now();
    console.log(`Sesi ${sid} mulai ${iso()} -- lensa harus tertutup. Menunggu sesi selesai (bisa ±20 menit)...`);
    let sesi: Record<string, any> | undefined;
    while (Date.now() - t0 < TIMEOUT_MS) {
      await sleep(10_000);
      const list: Record<string, any>[] = (await api('GET', '/feeding-session?limit=10')).data;
      sesi = list.find((x) => x.sessionId === sid);
      if (sesi?.endedAt) break;
    }
    await sleep(3_000); // event APPETITE terakhir

    const doses = sesi?.doseCount ?? NaN;
    const gram = doses * af.doseDurationS * settings.dispenser.gramPerSecond;
    writeCsv('f4-06-kamera-tertutup', [{
      session_id: sid, mulai_utc: sesi?.startedAt, selesai_utc: sesi?.endedAt ?? 'TIMEOUT',
      durasi_s: Math.round((Date.now() - t0) / 1000), stop_reason: sesi?.stopReason ?? 'TIMEOUT',
      dosis: doses, dosis_maks: af.maxDoses, pakan_g: gram.toFixed(2), dosis_maks_g: dosisMaksG.toFixed(2),
      burst_diterima: appetites.length, skor_burst: appetites.map((a) => a.score).join('|') || '-',
      p_maks_burst: appetites.map((a) => a.p_maks.toFixed(3)).join('|') || '-',
      reboot_atau_offline: kejadian.length,
    }]);
    writeCsv('nf3-01-memori-node3', bursts);
    if (kejadian.length) fs.writeFileSync(path.join(OUT_DIR, `nf3-01-kejadian-${STAMP}.txt`), kejadian.join('\n') + '\n');

    console.log(`\nF4-06: stop_reason=${sesi?.stopReason} dosis=${doses}/${af.maxDoses} pakan=${gram.toFixed(2)} g (maks ${dosisMaksG.toFixed(2)} g) -> ${doses <= af.maxDoses ? 'TIDAK melewati dosis_maks' : 'MELEWATI dosis_maks'}`);
    if (bursts.length) {
      const hMin = Math.min(...bursts.map((b) => +b.heap_min_B)), pMin = Math.min(...bursts.map((b) => +b.psram_min_B));
      console.log(`NF3-01: ${bursts.length} burst, heap internal bebas terendah ${hMin} B, PSRAM bebas terendah ${pMin} B, reboot/offline ${kejadian.length}`);
    } else console.log('NF3-01: TIDAK ada event APPETITE -- cek firmware/koneksi Node 3');
  } finally {
    await restore();
    console.log(`Pengaturan stopEnabled dikembalikan ke ${af.stopEnabled}.`);
    client.end();
  }
})().catch(async (e) => { console.error(e); await restore?.(); process.exit(1); });
