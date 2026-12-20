#!/usr/bin/env python3
"""
dedup_frames.py — Deduplikasi near-duplicate burst untuk dataset CV Node 3 SiNila.

Latar (ADR-004 / research-improving-cv-node3-accuracy): snapshot Node 3 diambil
dalam burst ±5 detik → banyak frame hampir identik. Ini bertindak seperti
oversampling; bila kembarannya berpindah lintas split, metrik val/test menjadi
over-optimistik (near-duplicate data leakage, arXiv 2304.02296). Dedup dilakukan
SEBELUM `prepare_dataset.py`.

Metode: dHash 64-bit (difference hash 8x9 grayscale) per frame; dalam SATU
`session_id` (burst per-menit), frame dibuang bila jarak Hamming-nya ke frame
yang sudah dipertahankan pada sesi itu <= threshold. Urutan pemrosesan
deterministik (sort filename) → hasil bisa direproduksi & dikutip di skripsi.

Pemakaian:
  python scripts/dedup_frames.py --labels datasets/labeled/cv/labels_v3.csv \
      --img-dir datasets/clean_xga_day --out datasets/labeled/cv/labels_v3_dedup.csv
  python scripts/dedup_frames.py --threshold 8   # lebih agresif

Output: CSV berkolom sama (baris near-dup DIBUANG) + laporan ringkas.
Baris buang=1 dilewatkan apa adanya (sudah ditolak prepare_dataset).
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import defaultdict
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow belum terpasang. Jalankan: python -m pip install Pillow")


def dhash64(path: Path) -> int:
    """dHash 64-bit: grayscale 9x8, bit=1 bila piksel kiri > kanan."""
    with Image.open(path) as im:
        g = im.convert("L").resize((9, 8), Image.LANCZOS)
    px = list(g.getdata())
    bits = 0
    for row in range(8):
        for col in range(8):
            left = px[row * 9 + col]
            right = px[row * 9 + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return bits


def hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", default="datasets/labeled/cv/labels_v3.csv")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--out", default="datasets/labeled/cv/labels_v3_dedup.csv")
    ap.add_argument("--threshold", type=int, default=6,
                    help="jarak Hamming <= ini (dalam satu sesi) dianggap duplikat (default 6)")
    ap.add_argument("--protect-hardneg", action="store_true",
                    help="JANGAN dedup frame hard-negative (ikan=0 & pakan=1 = waktu-makan "
                         "tanpa ikan). Frame ini berharga untuk memutus shortcut busa->ikan "
                         "(gap cv-v3-ikan-int8-collapse-shortcut), jadi semuanya dipertahankan.")
    args = ap.parse_args()

    labels_path = Path(args.labels)
    img_dir = Path(args.img_dir)
    if not labels_path.exists():
        sys.exit(f"CSV label tidak ada: {labels_path}")

    with labels_path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        rows = list(reader)
    print(f"Baris label       : {len(rows)} dari {labels_path}")

    by_session: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_session[r["session_id"]].append(r)

    kept: list[dict] = []
    dropped = 0
    missing = 0
    for session_id in sorted(by_session):
        session_rows = sorted(by_session[session_id], key=lambda r: r["filename"])
        kept_hashes: list[int] = []
        for r in session_rows:
            if r.get("buang") == "1":  # sudah pasti dibuang prepare_dataset — lewatkan saja
                kept.append(r)
                continue
            if args.protect_hardneg and r.get("ikan") == "0" and r.get("pakan") == "1":
                kept.append(r)   # hard-negative: pertahankan tanpa dedup
                continue
            p = img_dir / r["filename"]
            if not p.exists():
                missing += 1
                kept.append(r)
                continue
            h = dhash64(p)
            if any(hamming(h, k) <= args.threshold for k in kept_hashes):
                dropped += 1
                continue
            kept_hashes.append(h)
            kept.append(r)

    out_path = Path(args.out)
    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(kept)

    usable_in = sum(1 for r in rows if r.get("buang") != "1")
    usable_out = sum(1 for r in kept if r.get("buang") != "1")
    print(f"Threshold Hamming : <= {args.threshold} (scope: session_id)")
    print(f"Near-dup dibuang  : {dropped}")
    if missing:
        print(f"  ! file tidak ditemukan (dilewatkan tanpa dedup): {missing}")
    print(f"Usable            : {usable_in} -> {usable_out}")
    print(f"Output            : {out_path}")
    print("\nLanjut: python scripts/prepare_dataset.py --labels", out_path)


if __name__ == "__main__":
    main()
