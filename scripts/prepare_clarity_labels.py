#!/usr/bin/env python3
"""
prepare_clarity_labels.py — Persiapan labeling KEJERNIHAN AIR (bersih/keruh) SiNila.

Menggantikan heuristic backend (`sinila-be/src/services/waterClarityService.ts`)
dengan model ML klasifikasi gambar. Script ini menyiapkan bahan labeling manual
dari dataset yang sama dengan model CV Node 3 (`datasets/clean_xga_day/`).

Yang dilakukan:
  1. Port heuristic clarityIndex (contrast/blackLevel/stdLuma/brownness) ke Python
     dan hitung untuk SETIAP gambar — dipakai sebagai REFERENSI labeling, bukan
     ground truth (kolom `heuristic_index` + `heuristic_suggest`).
  2. Prefill label dari `datasets/referensi_kejernihan_air/{bersih,kotor}/`
     (contoh acuan yang sudah dipilih manual; `kotor` dipetakan ke `keruh`).
  3. Tulis template manifest `datasets/labeled/clarity/labels_clarity.csv`
     (kolom `clarity` diisi manual: `bersih` / `keruh`; `buang=1` untuk frame rusak).
  4. Montage thumbnail per hari dengan anotasi HHMMSS + heuristic index ke
     `datasets/labeled/clarity/montages/` — overview cepat untuk labeling.

Pemakaian:
  python scripts/prepare_clarity_labels.py
  python scripts/prepare_clarity_labels.py --img-dir datasets/clean_xga_day

Catatan: labels_clarity.csv TIDAK ditimpa jika sudah ada; ditulis sebagai
labels_clarity_template.csv sebagai gantinya, supaya label manual tidak hilang.
Metadata (session_id/day/mean_luma) dibaca dari labels_v2.csv bila tersedia.
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
    import numpy as np
except ImportError:
    sys.exit("Butuh Pillow + numpy. Jalankan: python -m pip install Pillow numpy")

NAME_RE = re.compile(r"^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})")

# Konstanta identik dengan waterClarityService.ts (jangan diubah sepihak)
SPLASH_LUMA_THRESH = 220
NIGHT_MEAN_LUMA = 50
MIN_CALM_FRACTION = 0.15
BATAS_KERUH = 35   # index <= ini  -> saran `keruh`
BATAS_BERSIH = 55  # index >= ini  -> saran `bersih`; di antaranya -> `ragu`


def parse_timestamp(filename: str):
    m = NAME_RE.match(filename)
    if not m:
        return None
    y, mo, d, hh, mm, ss = m.groups()
    return f"{y}-{mo}-{d}", f"{y}{mo}{d}T{hh}{mm}", f"{hh}{mm}{ss}"


def clarity_heuristic(path: Path):
    """Port 1:1 dari WaterClarityService.analyzeBuffer (tanpa hysteresis DB).

    Return (index_atau_None, reason, mean_luma). index None = malam / splash.
    """
    with Image.open(path) as im:
        arr = np.asarray(im.convert("RGB").resize((320, 240)), dtype=np.float32)

    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    mean_luma = float(luma.mean())

    if mean_luma < NIGHT_MEAN_LUMA:
        return None, "malam", mean_luma

    calm = luma < SPLASH_LUMA_THRESH
    if calm.mean() < MIN_CALM_FRACTION:
        return None, "splash", mean_luma

    calm_lumas = luma[calm]
    calm_std = float(calm_lumas.std())  # population std, sama dengan TS
    # TS: sorted[floor(n*0.05)] -> persentil-5 metode 'lower'
    black_level = float(np.sort(calm_lumas)[int(calm_lumas.size * 0.05)])
    brownness = float(((r > 100) & (r > g * 1.2) & (g > b * 1.1) & (b < 120))[calm].mean())

    # Gradien tengah (central difference) di piksel interior non-splash
    gx = np.abs(luma[1:-1, 2:] - luma[1:-1, :-2])
    gy = np.abs(luma[2:, 1:-1] - luma[:-2, 1:-1])
    inner_calm = calm[1:-1, 1:-1]
    grad = np.sqrt(gx * gx + gy * gy)[inner_calm]
    local_contrast = float(grad.mean()) if grad.size else 0.0

    contrast_score = min(100.0, local_contrast / 25 * 100)
    black_score = max(0.0, 100 - black_level / 255 * 200)
    std_score = min(100.0, calm_std / 40 * 100)
    brown_score = max(0.0, 100 - brownness * 200)

    index = max(0.0, min(100.0, 0.40 * contrast_score + 0.30 * black_score
                         + 0.20 * std_score + 0.10 * brown_score))
    return round(index, 1), "", mean_luma


def suggest(index):
    if index is None:
        return ""
    if index <= BATAS_KERUH:
        return "keruh"
    if index >= BATAS_BERSIH:
        return "bersih"
    return "ragu"


def load_reference_labels(ref_dir: Path) -> dict[str, str]:
    """datasets/referensi_kejernihan_air/{bersih,kotor}/ -> {filename: label}."""
    mapping = {"bersih": "bersih", "kotor": "keruh"}
    out: dict[str, str] = {}
    for sub, label in mapping.items():
        d = ref_dir / sub
        if d.is_dir():
            for p in d.iterdir():
                if p.suffix.lower() in {".jpg", ".jpeg"}:
                    out[p.name] = label
    return out


def load_metadata(labels_v2: Path) -> dict[str, dict]:
    if not labels_v2.exists():
        return {}
    rows = csv.DictReader(labels_v2.open(encoding="utf-8"))
    return {r["filename"]: r for r in rows}


def build_montage(day: str, items: list[tuple[Path, str, object]], out_dir: Path,
                  cols: int = 6, thumb_w: int = 160):
    """Grid thumbnail satu hari, anotasi 'HHMMSS  idx' di bawah tiap frame."""
    if not items:
        return
    thumb_h = thumb_w * 3 // 4
    caption_h = 14
    rows = (len(items) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * thumb_w, rows * (thumb_h + caption_h)), (24, 24, 24))
    draw = ImageDraw.Draw(canvas)
    for i, (path, hhmmss, idx) in enumerate(items):
        x = (i % cols) * thumb_w
        y = (i // cols) * (thumb_h + caption_h)
        try:
            with Image.open(path) as im:
                canvas.paste(im.convert("RGB").resize((thumb_w, thumb_h)), (x, y))
        except Exception as exc:
            print(f"  ! gagal thumbnail {path.name}: {exc}")
            continue
        idx_txt = f"{idx:.0f}" if isinstance(idx, float) else "-"
        color = (120, 220, 120) if isinstance(idx, float) and idx >= BATAS_BERSIH else \
                (240, 120, 120) if isinstance(idx, float) and idx <= BATAS_KERUH else \
                (220, 220, 120)
        draw.text((x + 3, y + thumb_h + 1), f"{hhmmss}  idx={idx_txt}", fill=color)
    out = out_dir / f"montage_{day}.jpg"
    canvas.save(out, quality=82)
    print(f"  montage {day}: {len(items)} frame -> {out.name}")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--ref-dir", default="datasets/referensi_kejernihan_air")
    ap.add_argument("--meta-csv", default="datasets/labeled/cv/labels_v2.csv")
    ap.add_argument("--out-dir", default="datasets/labeled/clarity")
    ap.add_argument("--cols", type=int, default=6)
    ap.add_argument("--thumb-w", type=int, default=160)
    args = ap.parse_args()

    img_dir = Path(args.img_dir)
    if not img_dir.is_dir():
        sys.exit(f"Folder gambar tidak ada: {img_dir}")

    out_dir = Path(args.out_dir)
    montage_dir = out_dir / "montages"
    montage_dir.mkdir(parents=True, exist_ok=True)

    ref_labels = load_reference_labels(Path(args.ref_dir))
    meta = load_metadata(Path(args.meta_csv))
    print(f"Referensi manual : {len(ref_labels)} file "
          f"(bersih={sum(1 for v in ref_labels.values() if v == 'bersih')}, "
          f"keruh={sum(1 for v in ref_labels.values() if v == 'keruh')})")

    files = sorted(p for p in img_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"})
    print(f"Frame ditemukan  : {len(files)} di {img_dir}")

    rows = []
    per_day: dict[str, list] = {}
    stats = {"bersih": 0, "keruh": 0, "ragu": 0, "malam": 0, "splash": 0}
    for i, p in enumerate(files, 1):
        ts = parse_timestamp(p.name)
        day, session_id, hhmmss = ts if ts else ("?", "?", "??????")
        index, reason, mean_luma = clarity_heuristic(p)
        sug = suggest(index) or reason
        stats[sug] = stats.get(sug, 0) + 1

        m = meta.get(p.name, {})
        rows.append({
            "filename": p.name,
            "clarity": ref_labels.get(p.name, ""),   # diisi manual: bersih / keruh
            "buang": "0",
            "heuristic_index": "" if index is None else index,
            "heuristic_suggest": sug,
            "session_id": m.get("session_id", session_id),
            "day": m.get("day", day),
            "mean_luma": m.get("mean_luma", round(mean_luma)),
        })
        per_day.setdefault(day, []).append((p, hhmmss, index))
        if i % 100 == 0:
            print(f"  heuristic {i}/{len(files)} ...")

    csv_path = out_dir / "labels_clarity.csv"
    if csv_path.exists():
        csv_path = out_dir / "labels_clarity_template.csv"
        print(f"[!] labels_clarity.csv sudah ada — template baru ditulis ke {csv_path.name}")
    fields = ["filename", "clarity", "buang", "heuristic_index", "heuristic_suggest",
              "session_id", "day", "mean_luma"]
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"\nManifest labeling: {csv_path} ({len(rows)} baris)")

    print("\n=== SEBARAN SARAN HEURISTIC (bukan ground truth) ===")
    for k in ["bersih", "ragu", "keruh", "malam", "splash"]:
        print(f"  {k:7}: {stats.get(k, 0)}")
    print(f"  prefill dari referensi manual: {sum(1 for r in rows if r['clarity'])}")

    print("\n=== MONTAGE PER HARI ===")
    for day in sorted(per_day):
        build_montage(day, per_day[day], montage_dir, args.cols, args.thumb_w)

    print("\nSelesai. Alur labeling:")
    print("  1. Buka montage di", montage_dir)
    print("  2. Isi kolom `clarity` (bersih/keruh) di", csv_path.name,
          "- kolom heuristic_* hanya referensi.")
    print("  3. Frame rusak/tidak jelas -> `buang=1` (malam & splash boleh dibuang juga).")
    print("  4. Lanjut: python scripts/prepare_clarity_dataset.py")


if __name__ == "__main__":
    main()
