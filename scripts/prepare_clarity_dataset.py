#!/usr/bin/env python3
"""
prepare_clarity_dataset.py — Persiapan dataset KEJERNIHAN AIR sebelum training (Colab).

Input:
  datasets/clean_xga_day/                     -> frame XGA siang (sama dengan CV Node 3)
  datasets/labeled/clarity/labels_clarity.csv -> manifest sudah diisi manual (clarity/buang)

Yang dilakukan:
  1. Validasi konsistensi CSV vs file di disk (orphan / belum dilabel / nilai tak valid).
  2. Buang baris `buang=1`, baris tanpa file, dan baris `clarity` kosong.
  3. Split train/val/test DETERMINISTIK dengan GROUPING per-session
     (anti-leakage: burst 5 detik dalam satu menit tidak boleh lintas split)
     + STRATIFIKASI kelas `keruh` (asumsi minoritas) merata antar split.
  4. Tulis manifest bersih ber-kolom `split`, salin gambar ke datasets/clarity_v1/images/,
     dan paket datasets/clarity_v1.zip (siap upload ke Colab).
  5. Cetak laporan balance per split + variasi data (luma, per-hari).

Pemakaian:
  python scripts/prepare_clarity_dataset.py
  python scripts/prepare_clarity_dataset.py --train 0.70 --val 0.15 --test 0.15 --seed 42

Sengaja hanya pakai stdlib (csv/shutil/zipfile/random) — pola sama dengan
scripts/prepare_dataset.py (CV Node 3) supaya reproducible & bisa dikutip di skripsi.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

VALID = {"bersih", "keruh"}


def load_rows(labels_path: Path, img_dir: Path):
    """Baca CSV -> (usable, missing_file, orphan, drop_buang, unlabeled, invalid)."""
    rows = list(csv.DictReader(labels_path.open(encoding="utf-8")))
    on_disk = {p.name for p in img_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"}}
    in_csv = {r["filename"] for r in rows}

    missing_file = sorted(in_csv - on_disk)  # ada di CSV, file hilang
    orphan = sorted(on_disk - in_csv)        # ada file, tak ada di CSV

    usable, drop_buang, unlabeled, invalid = [], [], [], []
    for r in rows:
        if r["filename"] not in on_disk:
            continue
        if r.get("buang", "0") == "1":
            drop_buang.append(r)
            continue
        label = (r.get("clarity") or "").strip().lower()
        if not label:
            unlabeled.append(r["filename"])
            continue
        if label not in VALID:
            invalid.append((r["filename"], label))
            continue
        r["clarity"] = label
        usable.append(r)
    return usable, missing_file, orphan, drop_buang, unlabeled, invalid


def grouped_stratified_split(usable, fracs, seed):
    """
    Bagi SESSION (bukan frame) ke train/val/test — greedy berbasis defisit relatif,
    session paling kaya `keruh` (minoritas) ditempatkan lebih dulu.
    """
    import random
    rng = random.Random(seed)

    sess = defaultdict(lambda: {"rows": [], "n": 0, "keruh": 0})
    for r in usable:
        s = sess[r["session_id"]]
        s["rows"].append(r)
        s["n"] += 1
        s["keruh"] += 1 if r["clarity"] == "keruh" else 0

    splits = ["train", "val", "test"]
    total_n = len(usable)
    total_keruh = sum(1 for r in usable if r["clarity"] == "keruh")
    target_n = {sp: fracs[sp] * total_n for sp in splits}
    target_k = {sp: fracs[sp] * total_keruh for sp in splits}
    cur_n = {sp: 0 for sp in splits}
    cur_k = {sp: 0 for sp in splits}
    assign = {}

    sids = list(sess.keys())
    rng.shuffle(sids)  # tie-break deterministik
    sids.sort(key=lambda sid: (sess[sid]["keruh"], sess[sid]["n"]), reverse=True)

    eps = 1e-6
    for sid in sids:
        s = sess[sid]
        best, best_score = None, None
        for sp in splits:
            rel_k = max(target_k[sp] - cur_k[sp], 0) / (target_k[sp] + eps)
            rel_n = max(target_n[sp] - cur_n[sp], 0) / (target_n[sp] + eps)
            score = 3.0 * rel_k * s["keruh"] + 0.5 * rel_n * s["n"]
            if best_score is None or score > best_score:
                best, best_score = sp, score
        assign[sid] = best
        cur_n[best] += s["n"]
        cur_k[best] += s["keruh"]

    for sid, sp in assign.items():
        for r in sess[sid]["rows"]:
            r["split"] = sp
    return usable


def report(usable):
    by = defaultdict(lambda: {"n": 0, "keruh": 0, "sess": set()})
    for r in usable:
        b = by[r["split"]]
        b["n"] += 1
        b["keruh"] += 1 if r["clarity"] == "keruh" else 0
        b["sess"].add(r["session_id"])
    print("\n=== BALANCE PER SPLIT ===")
    print(f"{'split':6} {'n':>4} {'sesi':>5} {'bersih':>7} {'keruh':>12}")
    for sp in ["train", "val", "test"]:
        b = by[sp]
        kp = f"{b['keruh']} ({b['keruh']/max(b['n'],1)*100:.0f}%)"
        print(f"{sp:6} {b['n']:>4} {len(b['sess']):>5} {b['n']-b['keruh']:>7} {kp:>12}")
    seen, leak = {}, 0
    for r in usable:
        s = r["session_id"]
        if s in seen and seen[s] != r["split"]:
            leak += 1
        seen[s] = r["split"]
    print(f"\nLeak session lintas split: {leak} (harus 0)")


def write_outputs(usable, out_dir: Path, img_src: Path, make_zip: bool):
    img_out = out_dir / "images"
    img_out.mkdir(parents=True, exist_ok=True)
    manifest = out_dir / "labels_clean.csv"

    fields = ["filename", "split", "clarity", "session_id", "day", "mean_luma"]
    with manifest.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for r in sorted(usable, key=lambda x: x["filename"]):
            w.writerow({k: r.get(k, "") for k in fields})
            shutil.copy2(img_src / r["filename"], img_out / r["filename"])

    print(f"\nManifest bersih : {manifest}")
    print(f"Gambar disalin  : {img_out} ({len(usable)} file)")

    if make_zip:
        zpath = out_dir.with_suffix(".zip")
        prefix = out_dir.name  # folder dalam-zip = nama out-dir (mis. clarity_v1)
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(manifest, f"{prefix}/labels_clean.csv")
            for r in usable:
                z.write(img_out / r["filename"], f"{prefix}/images/{r['filename']}")
        mb = zpath.stat().st_size / 1e6
        print(f"Bundle upload   : {zpath} ({mb:.1f} MB) -> upload ini ke Colab")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", default="datasets/labeled/clarity/labels_clarity.csv")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--out-dir", default="datasets/clarity_v1")
    ap.add_argument("--train", type=float, default=0.70)
    ap.add_argument("--val", type=float, default=0.15)
    ap.add_argument("--test", type=float, default=0.15)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--no-zip", action="store_true")
    args = ap.parse_args()

    labels_path = Path(args.labels)
    img_dir = Path(args.img_dir)
    if not labels_path.exists():
        sys.exit(f"Manifest tidak ada: {labels_path} — jalankan prepare_clarity_labels.py dulu")
    if not img_dir.is_dir():
        sys.exit(f"Folder gambar tidak ada: {img_dir}")
    if abs(args.train + args.val + args.test - 1.0) > 1e-6:
        sys.exit("train+val+test harus = 1.0")

    usable, missing_file, orphan, drop_buang, unlabeled, invalid = \
        load_rows(labels_path, img_dir)

    print("=== VALIDASI ===")
    print(f"Usable (label valid, buang!=1) : {len(usable)}")
    print(f"Dibuang buang=1                : {len(drop_buang)}")
    print(f"Belum dilabel (clarity kosong) : {len(unlabeled)}", unlabeled[:5])
    print(f"Nilai clarity tak valid        : {len(invalid)}", invalid[:5])
    print(f"CSV tanpa file (diabaikan)     : {len(missing_file)}", missing_file[:5])
    print(f"File tanpa baris CSV           : {len(orphan)}", orphan[:5])
    if invalid:
        sys.exit("[!] Perbaiki nilai clarity yang tak valid dulu (hanya bersih/keruh).")
    if not usable:
        sys.exit("[!] Tidak ada baris usable — isi kolom clarity dulu.")
    if unlabeled:
        print("  [i] Baris belum dilabel di-skip. Labeli semua untuk dataset maksimal.")

    fracs = {"train": args.train, "val": args.val, "test": args.test}
    usable = grouped_stratified_split(usable, fracs, args.seed)
    report(usable)

    lumas = [int(r["mean_luma"]) for r in usable if str(r.get("mean_luma", "")).strip()]
    days = sorted({r["day"] for r in usable})
    print("\n=== VARIASI DATA ===")
    print(f"Hari unik : {len(days)} ({days[0]} .. {days[-1]})")
    print(f"Sesi unik : {len({r['session_id'] for r in usable})}")
    if lumas:
        print(f"mean_luma : min={min(lumas)} max={max(lumas)} avg={sum(lumas)/len(lumas):.0f}")

    write_outputs(usable, Path(args.out_dir), img_dir, not args.no_zip)
    print("\nSelesai. Upload bundle ke Colab lalu jalankan notebooks/sinila_clarity_train.ipynb")


if __name__ == "__main__":
    main()
