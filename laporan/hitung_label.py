#!/usr/bin/env python3
"""
Bandingkan label manual (laporan/pelabelan/) dengan keputusan sistem di lapangan.

  python3 laporan/hitung_label.py   (dari root workspace)

Sisa pakan: pelet_terlihat (ya/tidak) lawan `detected` pada raw_leftover_logs.csv
-> matriks kebingungan, precision, recall, F1, dan rincian per posisi dosis.
Foto ikan: ikan_terlihat, jumlah_ikan, perilaku per status appetite dosis itu.
Baris "ragu" dan baris kosong tidak dihitung, tetapi jumlahnya dilaporkan.
"""
import csv
import json
import re
from collections import Counter

EXPORT = 'real-export-2026-07-27_2026-08-02-20260916-0918/csv'
DIR = 'laporan/pelabelan'


def read(path):
    with open(path, encoding='utf-8-sig') as fh:
        return list(csv.DictReader(fh))


key = {r['kode']: r['berkas_asli'] for r in read(f'{DIR}/kunci.csv')}
dose_of = lambda f: int(re.search(r'_dose(\d)', f).group(1))

# Status appetite per (sesi, dosis) dari metrics.doses.
status = {}
for s in read(f'{EXPORT}/raw_feeding_sessions.csv'):
    stamp = s['session_id'].removeprefix('session-')
    for d in json.loads(s['metrics']).get('doses', []):
        status[(stamp, d['dose'])] = d.get('appetiteScore') or 'tanpa rekaman'

# --- Sisa pakan ---
logs = read(f'{EXPORT}/raw_leftover_logs.csv')
detected = {r['snapshot_filename']: r['detected'] == 't' for r in logs}
field_cells = {r['snapshot_filename']: json.loads(r['metrics'])['grid_positives'] for r in logs}
rows = read(f'{DIR}/label_sisa_pakan.csv')
assert len(rows) == 53, len(rows)
skip = Counter()
cm = Counter()
per_dose = Counter()
for r in rows:
    lab = r['pelet_terlihat'].strip().lower()
    if lab not in ('ya', 'tidak'):
        skip[lab or 'kosong'] += 1
        continue
    f = key[r['kode']]
    sys_ = detected[f]
    cell = ('TP' if sys_ else 'FN') if lab == 'ya' else ('FP' if sys_ else 'TN')
    cm[cell] += 1
    per_dose[(dose_of(f), cell)] += 1

tp, fp, fn, tn = (cm[k] for k in ('TP', 'FP', 'FN', 'TN'))
p = tp / (tp + fp) if tp + fp else float('nan')
rc = tp / (tp + fn) if tp + fn else float('nan')
f1 = 2 * p * rc / (p + rc) if tp else float('nan')
print('SISA PAKAN (label manual vs keputusan lapangan)')
print(f'  dihitung {sum(cm.values())}, dilewati {dict(skip)}')
print(f'  TP={tp} FP={fp} FN={fn} TN={tn}  precision={p:.3f} recall={rc:.3f} F1={f1:.3f}')
for d in (1, 2, 3):
    print(f'  dosis {d}: ' + ' '.join(f'{k}={per_dose[(d, k)]}' for k in ('TP', 'FP', 'FN', 'TN')))
loc = Counter(r['lokasi_pelet'].strip().lower() or 'kosong' for r in rows if r['pelet_terlihat'].strip().lower() == 'ya')
print(f'  lokasi pelet pada foto berpelet: {dict(loc)}')
# Jumlah sel berpelet: tanda manual (GUI) lawan sel positif yang tercatat di lapangan.
pairs = [(len(r['sel_pelet'].split()), field_cells[key[r['kode']]]) for r in rows
         if r.get('sel_pelet') is not None and r['pelet_terlihat'].strip().lower() in ('ya', 'tidak')]
if pairs:
    print(f'  sel manual vs sel lapangan (n={len(pairs)}): rata-rata {sum(a for a, _ in pairs) / len(pairs):.2f} vs '
          f'{sum(b for _, b in pairs) / len(pairs):.2f}; sama persis {sum(a == b for a, b in pairs)}')

# --- Foto ikan ---
rows = read(f'{DIR}/label_ikan.csv')
assert len(rows) == 53, len(rows)
by = {}
for r in rows:
    f = key[r['kode']]
    m = re.match(r'(\d{8}T\d{4})_dose(\d)', f)
    st = status.get((m.group(1), int(m.group(2))), 'tanpa rekaman')
    by.setdefault(st, []).append(r)
print('\nFOTO IKAN (frame P(ikan) tertinggi per burst) per status appetite')
for st in ('TINGGI', 'SEDANG', 'RENDAH', 'tanpa rekaman'):
    rs = by.get(st, [])
    if not rs:
        continue
    print(f'  {st} (n={len(rs)})')
    for col in ('ikan_terlihat', 'perilaku'):
        print(f'    {col}: {dict(Counter(r[col].strip().lower() or "kosong" for r in rs))}')
    n = [int(r['jumlah_ikan']) for r in rs if r['jumlah_ikan'].strip().isdigit()]
    if n:
        print(f'    jumlah ikan bertitik: rata-rata {sum(n) / len(n):.1f}, median {sorted(n)[len(n) // 2]}, n={len(n)}')
