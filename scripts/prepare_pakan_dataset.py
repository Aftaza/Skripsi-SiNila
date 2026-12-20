#!/usr/bin/env python3
"""
prepare_pakan_dataset.py — Validasi anotasi sel + split + bundel Colab untuk
patch classifier pakan backend (ADR-004).

Input:
  - datasets/labeled/pakan_cells/labels_pakan_cells.csv  (anotasi sel, dari GUI)
  - datasets/labeled/cv/labels_v3_dedup.csv              (sumber frame NEGATIF
    pakan=0 ter-dedup; frame positif TIDAK di-dedup karena tiap anotasi sel
    adalah data berharga)

Yang dilakukan:
  1. Validasi anotasi (semua terisi; sel 1..48; tanpa duplikat).
  2. Susun tabel frame: positif (ada sel pelet), checked-negatif ("-"),
     negatif (pakan=0 dari labels_v3_dedup).
  3. Split train/val/test 70/15/15 di level SESI (burst tidak lintas split)
     dan stratified berdasarkan frame-positif. Deterministik (seed 42).
  4. Salin frame yang terpakai + tulis manifest `cells.csv` -> zip
     `datasets/pakan_v1.zip` (di-upload ke Colab; sel di-crop on-the-fly
     di notebook, jadi zip tetap ramping).

Manifest cells.csv: filename, split, cells_pakan ("11,12" | "-"), session_id, day.
Frame "-" dan pakan=0 keduanya berarti: SEMUA 48 sel negatif.

Pemakaian:
  python scripts/prepare_pakan_dataset.py
"""

from __future__ import annotations

import argparse
import csv
import random
import shutil
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

N_CELLS = 48


def parse_cells(value: str):
    v = value.strip()
    if v == "":
        return None
    if v == "-":
        return set()
    out = set()
    for tok in v.split(","):
        tok = tok.strip()
        if not tok.isdigit() or not (1 <= int(tok) <= N_CELLS):
            raise ValueError(f"nilai sel tidak valid: {tok!r}")
        out.add(int(tok))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cells", default="datasets/labeled/pakan_cells/labels_pakan_cells.csv")
    ap.add_argument("--neg-labels", default="datasets/labeled/cv/labels_v3_dedup.csv")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--out-dir", default="datasets/pakan_v1")
    ap.add_argument("--train", type=float, default=0.70)
    ap.add_argument("--val", type=float, default=0.15)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--no-zip", action="store_true")
    args = ap.parse_args()

    img_dir = Path(args.img_dir)

    # ---- 1. anotasi sel (frame pakan=1 yang sudah dicek manusia) ----
    frames: dict[str, dict] = {}
    n_bad = 0
    with Path(args.cells).open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try:
                cells = parse_cells(r["cells_pakan"])
            except ValueError as e:
                print(f"  ! {r['filename']}: {e}")
                n_bad += 1
                continue
            if cells is None:
                print(f"  ! {r['filename']}: belum dianotasi (kosong)")
                n_bad += 1
                continue
            frames[r["filename"]] = {
                "filename": r["filename"], "session_id": r["session_id"],
                "day": r["day"], "cells": cells,
            }
    if n_bad:
        sys.exit(f"STOP: {n_bad} baris anotasi bermasalah — perbaiki dulu di GUI.")
    n_pos_frames = sum(1 for v in frames.values() if v["cells"])
    n_dash = len(frames) - n_pos_frames
    n_pos_cells = sum(len(v["cells"]) for v in frames.values())
    print(f"Anotasi valid  : {len(frames)} frame ({n_pos_frames} berpelet, {n_dash} '-'), "
          f"{n_pos_cells} sel positif")

    # ---- 2. frame negatif (pakan=0, ter-dedup) ----
    n_neg_added = 0
    with Path(args.neg_labels).open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["pakan"] == "0" and r.get("buang") != "1" and r["filename"] not in frames:
                frames[r["filename"]] = {
                    "filename": r["filename"], "session_id": r["session_id"],
                    "day": r["day"], "cells": set(),
                }
                n_neg_added += 1
    print(f"Frame pakan=0  : +{n_neg_added} (dari {args.neg_labels})")

    rows = [v for v in frames.values() if (img_dir / v["filename"]).exists()]
    missing = len(frames) - len(rows)
    if missing:
        print(f"  ! {missing} frame tidak ditemukan di {img_dir} — dilewati")

    # ---- 3. split per sesi, stratified berdasarkan sel-positif ----
    rng = random.Random(args.seed)
    sessions = defaultdict(list)
    for v in rows:
        sessions[v["session_id"]].append(v)
    sess_list = []
    for sid, items in sessions.items():
        sess_list.append((sid, len(items), sum(len(i["cells"]) for i in items)))
    # Urut sesi dari sel-positif terbanyak, bagikan ke split yang paling
    # "kekurangan" relatif target -> proporsi positif merata; deterministik.
    rng.shuffle(sess_list)
    sess_list.sort(key=lambda t: -t[2])
    fr = {"train": args.train, "val": args.val, "test": 1.0 - args.train - args.val}
    total = len(rows)
    assigned = {"train": 0, "val": 0, "test": 0}
    split_of: dict[str, str] = {}
    for sid, n, _pos in sess_list:
        best = min(fr, key=lambda s: (assigned[s] / max(total * fr[s], 1e-9)))
        split_of[sid] = best
        assigned[best] += n
    for v in rows:
        v["split"] = split_of[v["session_id"]]

    print("\n=== BALANCE PER SPLIT (frame & sel) ===")
    print(f"{'split':6} {'frame':>6} {'sesi':>5} {'frame+':>7} {'sel+':>6} {'sel-':>7}")
    for sp in ["train", "val", "test"]:
        sub = [v for v in rows if v["split"] == sp]
        fpos = sum(1 for v in sub if v["cells"])
        cpos = sum(len(v["cells"]) for v in sub)
        cneg = len(sub) * N_CELLS - cpos
        nsess = len({v["session_id"] for v in sub})
        print(f"{sp:6} {len(sub):6d} {nsess:5d} {fpos:7d} {cpos:6d} {cneg:7d}")
    leak = sum(1 for sid in sessions if len({v['split'] for v in sessions[sid]}) > 1)
    print(f"Leak sesi lintas split: {leak} (harus 0)")

    # ---- 4. tulis output ----
    out_dir = Path(args.out_dir)
    img_out = out_dir / "images"
    if img_out.exists():
        shutil.rmtree(img_out)
    img_out.mkdir(parents=True)
    for v in rows:
        shutil.copy2(img_dir / v["filename"], img_out / v["filename"])

    csv_path = out_dir / "cells.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["filename", "split", "cells_pakan",
                                          "session_id", "day"])
        w.writeheader()
        for v in sorted(rows, key=lambda v: v["filename"]):
            w.writerow({"filename": v["filename"], "split": v["split"],
                        "cells_pakan": ",".join(map(str, sorted(v["cells"]))) or "-",
                        "session_id": v["session_id"], "day": v["day"]})
    print(f"\nManifest : {csv_path} ({len(rows)} frame)")
    print(f"Gambar   : {img_out}")

    if not args.no_zip:
        zpath = out_dir.with_suffix(".zip")
        prefix = out_dir.name
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(csv_path, f"{prefix}/cells.csv")
            for p in sorted(img_out.iterdir()):
                z.write(p, f"{prefix}/images/{p.name}")
        print(f"Bundle   : {zpath} ({zpath.stat().st_size/1e6:.1f} MB) -> upload ke Colab")

    print("\nLanjut: jalankan Bagian B notebook notebooks/sinila_cv_node3_train.ipynb")


if __name__ == "__main__":
    main()
