/**
 * Uji transmisi MQTT (RM 2): latensi round-trip N pesan + waktu deteksi LWT.
 * MENGUKUR apa pun yang terhubung ke broker — tidak ada angka bawaan. Hasil dari
 * simulator BUKAN bukti lapangan (latensi valve simulator di-hardcode 312 ms).
 *
 * Jalankan dari sinila-be/ (broker host: port 1883 dipublish compose):
 *   npx tsx scripts/uji-mqtt.ts latency [N=50]
 *     -> client publish QoS1 ke topik uji & menerima balik pesannya sendiri
 *        (round-trip client<->broker; tidak menggerakkan valve).
 *   npx tsx scripts/uji-mqtt.ts lwt [node1]
 *     -> tunggu "offline" di sinila/<node>/status, lalu cabut daya node.
 *        Waktu deteksi = pesan terakhir dari node -> LWT "offline" tiba.
 * Env: MQTT_URL (default mqtt://localhost:1883), MQTT_USERNAME, MQTT_PASSWORD (.env).
 */
import 'dotenv/config';
import mqtt from 'mqtt';

const [mode = 'latency', arg] = process.argv.slice(2);
const client = mqtt.connect(process.env.MQTT_URL || 'mqtt://localhost:1883', {
  username: process.env.MQTT_USERNAME,
  password: process.env.MQTT_PASSWORD,
  connectTimeout: 10_000,
});
client.on('error', (e) => { console.error('[MQTT] error:', e.message); process.exit(1); });

function latency(n: number) {
  const topic = `sinila/test/latency/${process.pid}`;
  const sentAt = new Map<number, bigint>();
  const rtt: number[] = [];
  let seq = 0;

  const finish = () => {
    const ok = rtt.length;
    const s = [...rtt].sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / (ok || 1);
    console.log(`\nTerkirim ${n}, diterima ${ok} -> PDR ${((ok / n) * 100).toFixed(1)}%`);
    if (ok) console.log(`RTT ms: min ${s[0].toFixed(1)} | rata-rata ${mean.toFixed(1)} | maks ${s[ok - 1].toFixed(1)}`);
    client.end();
  };

  client.subscribe(topic, { qos: 1 }, () => {
    const send = () => {
      if (seq === n) { setTimeout(finish, 3000); return; } // tunggu pesan telat
      const i = seq++;
      sentAt.set(i, process.hrtime.bigint());
      client.publish(topic, JSON.stringify({ i }), { qos: 1 });
      setTimeout(send, 200);
    };
    send();
  });
  client.on('message', (_t, buf) => {
    const { i } = JSON.parse(buf.toString());
    const t0 = sentAt.get(i);
    if (t0 === undefined) return;
    sentAt.delete(i);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    rtt.push(ms);
    console.log(`#${String(i + 1).padStart(2)}  ${ms.toFixed(1)} ms`);
  });
}

function lwt(node: string) {
  let lastSeen: number | null = null;
  client.subscribe(`sinila/${node}/#`, { qos: 1 }, () =>
    console.log(`Memantau sinila/${node}/# — cabut daya ${node} sekarang...`));
  client.on('message', (topic, buf, packet) => {
    if (packet.retain) return; // pesan retained = histori broker, bukan aktivitas node saat ini
    const msg = buf.toString().trim();
    if (topic === `sinila/${node}/status` && msg === 'offline') {
      if (lastSeen === null) { console.log('LWT offline tiba sebelum ada pesan live dari node — ulangi.'); client.end(); return; }
      console.log(`LWT offline diterima ${((Date.now() - lastSeen) / 1000).toFixed(1)} detik setelah pesan terakhir node.`);
      client.end();
      return;
    }
    if (!topic.endsWith('/command')) lastSeen = Date.now();
  });
}

client.on('connect', () => {
  if (mode === 'latency') latency(parseInt(arg || '50', 10));
  else if (mode === 'lwt') lwt(arg || 'node1');
  else { console.error('Mode: latency | lwt'); process.exit(1); }
});
