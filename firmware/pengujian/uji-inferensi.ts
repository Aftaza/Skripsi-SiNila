/**
 * Waktu komputasi inferensi backend (Seg 1 & Seg 5): model clarity (RM2) dan
 * model sisa pakan (feeder), memakai service backend apa adanya.
 *   total    = analyzeBuffer() utuh (decode JPEG + preprocess sharp + ONNX + gate)
 *   onnx_run = session.run() saja
 * Panggilan pertama (muat model ONNX) dilaporkan terpisah sebagai cold start.
 *
 * Jalankan dari container backend (`/app`); tanpa argumen dir, folder default
 * diambil relatif terhadap skrip dari demo/images/clarity atau feed:
 *   npx tsx firmware/pengujian/uji-inferensi.ts clarity
 *   npx tsx firmware/pengujian/uji-inferensi.ts leftover
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { WaterClarityService } from '../../src/services/waterClarityService';
import { LeftoverDetectionService } from '../../src/services/leftoverDetectionService';

const [model = 'clarity', dirArg] = process.argv.slice(2);
const ROOT = dirArg || path.resolve(__dirname, '../../demo/images', model === 'leftover' ? 'feed' : 'clarity');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.toLowerCase().endsWith('.jpg') ? [p] : [];
  });
}

(async () => {
  // Repo stub: tanpa DB. Nilai setelan leftover = default env backend.
  const svc: any = model === 'leftover'
    ? new LeftoverDetectionService({} as any, { get: async () => ({ leftoverCellThreshold: 0.8, leftoverCoverageMin: 1 }) } as any)
    : new WaterClarityService({ findLatest: async () => null } as any);
  if (!['clarity', 'leftover'].includes(model)) throw new Error(`Model tidak dikenal: ${model}`);

  const files = walk(ROOT).sort();
  if (files.length === 0) throw new Error(`Tidak ada .jpg di ${ROOT}`);

  // Cold start: muat sesi ONNX, lalu bungkus run() untuk mengukur ONNX saja.
  const tCold = performance.now();
  await svc.analyzeBuffer(fs.readFileSync(files[0]));
  const coldMs = performance.now() - tCold;
  const sess = await svc.getSession();
  const origRun = sess.run.bind(sess);
  let runMs = 0;
  sess.run = async (...args: any[]) => { const t = performance.now(); const r = await origRun(...args); runMs += performance.now() - t; return r; };

  const rows: string[] = ['file,total_ms,onnx_run_ms,hasil'];
  const tot: number[] = [], run: number[] = [];
  for (const f of files) {
    const buf = fs.readFileSync(f);
    runMs = 0;
    const t = performance.now();
    const r = await svc.analyzeBuffer(buf);
    const ms = performance.now() - t;
    const hasil = model === 'leftover' ? `${r.detected ? 'ADA' : 'TIDAK'} ${r.coverage_percent ?? r.coveragePercent ?? ''}%` : (r.status ?? 'GATE');
    tot.push(ms); if (runMs > 0) run.push(runMs);
    rows.push(`${path.relative(ROOT, f)},${ms.toFixed(1)},${runMs.toFixed(1)},${hasil}`);
    console.log(`${path.relative(ROOT, f).padEnd(50)} total=${ms.toFixed(1)} ms onnx=${runMs.toFixed(1)} ms ${hasil}`);
  }

  const stat = (v: number[]) => {
    if (v.length === 0) return 'n=0 (semua foto kena gate malam/cipratan -> ONNX tidak dijalankan)';
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, v.length - 1));
    return `n=${v.length} rata2=${m.toFixed(1)} sd=${sd.toFixed(1)} min=${Math.min(...v).toFixed(1)} maks=${Math.max(...v).toFixed(1)} ms`;
  };
  console.log(`\nCPU: ${os.cpus()[0]?.model} x${os.cpus().length} | Node ${process.version}`);
  console.log(`Cold start (muat model + foto pertama): ${coldMs.toFixed(1)} ms`);
  console.log(`analyzeBuffer total : ${stat(tot)}`);
  console.log(`session.run (ONNX)  : ${stat(run)}`);

  const outDir = path.join(__dirname, 'hasil');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `inferensi-${model}-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
  fs.writeFileSync(out, rows.join('\n') + '\n');
  console.log(`CSV: ${path.relative(process.cwd(), out)}`);
})().catch((e) => { console.error(e); process.exit(1); });
