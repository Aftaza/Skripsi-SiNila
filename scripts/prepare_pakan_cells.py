#!/usr/bin/env python3
"""
prepare_pakan_cells.py — Persiapan anotasi SEL pakan (grid 8x6) untuk patch
classifier backend (ADR-004 amendemen 2026-07-12).

Latar: deteksi sisa pakan dipindah dari edge ke backend sebagai klasifikasi
per-sel — frame XGA 1024x768 dibagi grid 8 kolom x 6 baris = 48 sel 128x128 px,
tiap sel diklasifikasi ada/tidak-ada pelet oleh MobileNetV2 kecil (ONNX).
Untuk melatihnya dibutuhkan label level-sel:
  - Frame `pakan=0` -> SEMUA selnya otomatis negatif (tanpa anotasi manual).
  - Frame `pakan=1` -> sel berpelet harus ditandai manual. Script ini yang
    menyiapkan bahannya.

Yang dilakukan:
  1. Ambil frame `pakan=1` & `buang=0` dari CSV label frame-level (labels_v3).
  2. Render OVERLAY tiap frame: garis grid 8x6 + nomor sel 1..48 (row-major,
     kiri-atas = 1) di atas gambar resolusi penuh -> `overlays/`.
  3. Tulis template `labels_pakan_cells.csv` (kolom `cells_pakan` diisi manual).

Cara mengisi `cells_pakan` (per baris/frame, sambil melihat overlay-nya):
  - Tulis nomor sel yang berisi pelet, dipisah koma. Contoh: `11,12,19`
  - `-` (strip) = sudah dicek, TIDAK ada pelet terlihat (label frame ternyata
    meleset / pelet sudah habis). Sel dianggap negatif semua.
  - Kosong = BELUM dikerjakan (dibedakan dari `-`).

Pemakaian:
  python scripts/prepare_pakan_cells.py
  python scripts/prepare_pakan_cells.py --labels datasets/labeled/cv/labels_v3.csv

Catatan: labels_pakan_cells.csv TIDAK ditimpa jika sudah ada isi manual;
ditulis sebagai labels_pakan_cells_template.csv sebagai gantinya.
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit("Pillow belum terpasang. Jalankan: python -m pip install Pillow")

XGA = (1024, 768)


def load_font(size: int):
    for name in ("arial.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except Exception:
            continue
    return ImageFont.load_default()


def render_overlay(src: Path, dst: Path, cols: int, rows: int, font):
    with Image.open(src) as im:
        im = im.convert("RGB")
        if im.size != XGA:
            im = im.resize(XGA)
        draw = ImageDraw.Draw(im)
        cw, ch = XGA[0] // cols, XGA[1] // rows
        # Garis grid: kuning dengan bayangan hitam supaya terbaca di air terang/gelap
        for c in range(1, cols):
            x = c * cw
            draw.line([(x + 1, 0), (x + 1, XGA[1])], fill=(0, 0, 0), width=1)
            draw.line([(x, 0), (x, XGA[1])], fill=(255, 230, 0), width=1)
        for r in range(1, rows):
            y = r * ch
            draw.line([(0, y + 1), (XGA[0], y + 1)], fill=(0, 0, 0), width=1)
            draw.line([(0, y), (XGA[0], y)], fill=(255, 230, 0), width=1)
        # Nomor sel 1..48 row-major di pojok kiri-atas tiap sel (outline hitam)
        for idx in range(cols * rows):
            r, c = divmod(idx, cols)
            x, y = c * cw + 4, r * ch + 2
            txt = str(idx + 1)
            draw.text((x, y), txt, font=font, fill=(255, 230, 0),
                      stroke_width=2, stroke_fill=(0, 0, 0))
        im.save(dst, quality=88)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", default="datasets/labeled/cv/labels_v3.csv",
                    help="CSV label frame-level (sumber daftar frame pakan=1)")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--out-dir", default="datasets/labeled/pakan_cells")
    ap.add_argument("--cols", type=int, default=8)
    ap.add_argument("--rows", type=int, default=6)
    ap.add_argument("--font-size", type=int, default=26)
    args = ap.parse_args()

    img_dir = Path(args.img_dir)
    out_dir = Path(args.out_dir)
    overlay_dir = out_dir / "overlays"
    overlay_dir.mkdir(parents=True, exist_ok=True)

    with Path(args.labels).open(encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f)
                if r["pakan"] == "1" and r.get("buang") != "1"]
    rows.sort(key=lambda r: r["filename"])
    print(f"Frame pakan=1 (usable): {len(rows)} dari {args.labels}")
    print(f"Grid: {args.cols}x{args.rows} = {args.cols*args.rows} sel "
          f"({XGA[0]//args.cols}x{XGA[1]//args.rows} px per sel)")

    font = load_font(args.font_size)
    missing = 0
    for i, r in enumerate(rows, 1):
        src = img_dir / r["filename"]
        if not src.exists():
            print(f"  ! hilang: {r['filename']}")
            missing += 1
            continue
        render_overlay(src, overlay_dir / r["filename"], args.cols, args.rows, font)
        if i % 100 == 0:
            print(f"  overlay {i}/{len(rows)} ...")

    csv_path = out_dir / "labels_pakan_cells.csv"
    if csv_path.exists():
        with csv_path.open(encoding="utf-8") as f:
            if any(row.get("cells_pakan", "").strip() for row in csv.DictReader(f)):
                csv_path = out_dir / "labels_pakan_cells_template.csv"
                print(f"[!] labels_pakan_cells.csv sudah berisi anotasi — "
                      f"template baru ditulis ke {csv_path.name}")
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["filename", "cells_pakan", "session_id", "day"])
        w.writeheader()
        for r in rows:
            w.writerow({"filename": r["filename"], "cells_pakan": "",
                        "session_id": r["session_id"], "day": r["day"]})

    print(f"\nOverlay grid  : {overlay_dir} ({len(rows) - missing} file)")
    print(f"Template CSV  : {csv_path} ({len(rows)} baris)")
    if missing:
        print(f"  ! {missing} frame tidak ditemukan di {img_dir}")
    print("\nAlur anotasi:")
    print("  1. Buka overlay per file (nomor sel tertulis di tiap kotak).")
    print("  2. Isi kolom `cells_pakan`: nomor sel berpelet dipisah koma, mis. 11,12,19")
    print("     `-` = tidak ada pelet terlihat; kosong = belum dikerjakan.")
    print("  3. Frame pakan=0 TIDAK perlu dianotasi (otomatis semua sel negatif).")
    print("  4. Lanjut (setelah terisi): scripts/prepare_pakan_dataset.py")


if __name__ == "__main__":
    main()
