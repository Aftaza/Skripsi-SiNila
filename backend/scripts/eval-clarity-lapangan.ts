/**
 * Evaluasi model clarity ONNX pada 70 foto lapangan (demo/image_clarity) — RM 1.
 * Label ground truth = nama folder (bersih/ -> BERSIH, kotor/ -> KERUH).
 * Memakai pipeline backend apa adanya (WaterClarityService.analyzeBuffer: gate
 * malam/cipratan + ONNX + histeresis) — tanpa histori, jadi zona ragu -> BERSIH.
 * Jalankan dari sinila-be/: npx tsx scripts/eval-clarity-lapangan.ts [dir]
 */
import * as fs from 'fs';
import * as path from 'path';
import { WaterClarityService } from '../src/services/waterClarityService';

const ROOT = process.argv[2] || path.join(process.cwd(), '../demo/image_clarity');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.toLowerCase().endsWith('.jpg') ? [p] : [];
  });
}

(async () => {
  // Repo stub: tanpa histori status -> histeresis tidak memengaruhi hasil evaluasi.
  const svc = new WaterClarityService({ findLatest: async () => null } as any);
  const files = walk(ROOT).sort();
  if (files.length === 0) throw new Error(`Tidak ada .jpg di ${ROOT}`);

  const cm = { TP: 0, FN: 0, FP: 0, TN: 0 }; // positif = KERUH
  let gated = 0;
  for (const f of files) {
    const truth = f.split(path.sep).includes('kotor') ? 'KERUH' : 'BERSIH';
    const r = await svc.analyzeBuffer(fs.readFileSync(f));
    const pred = r.status;
    console.log(`${path.relative(ROOT, f).padEnd(48)} truth=${truth.padEnd(6)} pred=${pred ?? 'GATE'} idx=${r.clarityIndex ?? '-'}`);
    if (pred === null) { gated++; continue; }
    if (truth === 'KERUH') pred === 'KERUH' ? cm.TP++ : cm.FN++;
    else pred === 'KERUH' ? cm.FP++ : cm.TN++;
  }

  const n = cm.TP + cm.FN + cm.FP + cm.TN;
  const pct = (x: number) => (Number.isFinite(x) ? (x * 100).toFixed(2) + '%' : '-');
  const precision = cm.TP / (cm.TP + cm.FP);
  const recall = cm.TP / (cm.TP + cm.FN);
  console.log('\n=== Confusion matrix (positif = KERUH) ===');
  console.log(`                 pred KERUH  pred BERSIH`);
  console.log(`truth KERUH      ${String(cm.TP).padStart(10)}  ${String(cm.FN).padStart(11)}`);
  console.log(`truth BERSIH     ${String(cm.FP).padStart(10)}  ${String(cm.TN).padStart(11)}`);
  console.log(`\nTotal foto: ${files.length} | dinilai: ${n} | ditolak gate (malam/cipratan): ${gated}`);
  console.log(`Akurasi : ${pct((cm.TP + cm.TN) / n)}`);
  console.log(`Presisi : ${pct(precision)}`);
  console.log(`Recall  : ${pct(recall)}`);
  console.log(`F1      : ${pct((2 * precision * recall) / (precision + recall))}`);
})();
