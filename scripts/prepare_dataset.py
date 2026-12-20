#!/usr/bin/env python3
"""
prepare_dataset.py — Persiapan dataset CV Node 3 SiNila sebelum training (Colab).

Input:
  datasets/clean_xga_day/        -> frame XGA siang (hasil eda_label_helper.py)
  datasets/labeled/cv/labels.csv -> manifest multi-label sudah diisi manual (ikan/pakan/buang)

Yang dilakukan:
  1. Validasi konsistensi CSV vs file di disk (orphan / belum dilabel).
  2. Buang baris `buang=1` dan baris tanpa file gambar.
  3. Buat split train/val/test DETERMINISTIK dengan GROUPING per-session
     (anti-leakage: burst 5 detik dalam satu menit tidak boleh lintas split)
     + STRATIFIKASI multi-label (utamakan `pakan` minoritas seimbang antar split).
  4. Tulis manifest bersih ber-kolom `split`, salin gambar ke datasets/cv_v1/images/,
     dan paket datasets/cv_v1.zip (siap upload ke Colab / Edge Impulse BYOM).
  5. Cetak laporan balance per split + variasi data (luma, per-hari).

Pemakaian:
  python scripts/prepare_dataset.py
  python scripts/prepare_dataset.py --train 0.70 --val 0.15 --test 0.15 --seed 42

Sengaja hanya pakai stdlib (csv/shutil/zipfile/random) supaya bisa jalan tanpa
dependency tambahan. Split bersifat reproducible (seed tetap) sehingga hasil
train/val/test sama setiap kali dijalankan dan bisa dicantumkan di skripsi.
"""

from __future__ import annotations

import argparse
import csv
import shutil
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

LABELS = ["ikan", "pakan"]


def load_rows(labels_path: Path, img_dir: Path):
    """Baca CSV, kembalikan (usable, missing_file, unlabeled, drop_buang)."""
    rows = list(csv.DictReader(labels_path.open(encoding="utf-8")))
    on_disk = {p.name for p in img_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"}}
    labeled = {r["filename"] for r in rows}

    missing_file = sorted(labeled - on_disk)      # ada di CSV, file hilang
    unlabeled = sorted(on_disk - labeled)         # ada file, tak ada di CSV

    usable, drop_buang = [], []
    for r in rows:
        if r["filename"] not in on_disk:
            continue
        if r.get("buang", "0") == "1":
            drop_buang.append(r)
        else:
            usable.append(r)
    return usable, missing_file, unlabeled, drop_buang


def session_profiles(usable):
    """Kelompokkan per session_id; profil = jumlah frame & positif tiap label."""
    sess = defaultdict(lambda: {"rows": [], "n": 0, **{f"{l}_pos": 0 for l in LABELS}})
    for r in usable:
        s = sess[r["session_id"]]
        s["rows"].append(r)
        s["n"] += 1
        for l in LABELS:
            s[f"{l}_pos"] += int(r[l])
    return sess


def grouped_stratified_split(usable, fracs, seed):
    """
    Bagi SESSION (bukan frame) ke train/val/test.
    Greedy berbasis defisit: tempatkan session paling kaya `pakan` lebih dulu
    ke split yang paling kekurangan, supaya kelas minoritas merata.
    """
    import random
    rng = random.Random(seed)

    sess = session_profiles(usable)
    total_n = len(usable)
    total_pos = {l: sum(int(r[l]) for r in usable) for l in LABELS}

    splits = ["train", "val", "test"]
    target_n = {s: fracs[s] * total_n for s in splits}
    target_pos = {s: {l: fracs[s] * total_pos[l] for l in LABELS} for s in splits}
    cur_n = {s: 0 for s in splits}
    cur_pos = {s: {l: 0 for l in LABELS} for s in splits}
    assign = {}

    # Urutkan session: pakan terbanyak dulu (rarest label binding), lalu ikan, lalu besar.
    # Acak tie-break deterministik via rng untuk hindari bias urutan nama.
    sids = list(sess.keys())
    rng.shuffle(sids)
    sids.sort(key=lambda sid: (sess[sid]["pakan_pos"], sess[sid]["ikan_pos"], sess[sid]["n"]),
              reverse=True)

    eps = 1e-6
    for sid in sids:
        s = sess[sid]
        best, best_score = None, None
        for sp in splits:
            # defisit RELATIF (terhadap target masing-masing split) supaya kelas
            # minoritas tersebar proporsional — bukan menumpuk di split terbesar.
            rel_pakan = max(target_pos[sp]["pakan"] - cur_pos[sp]["pakan"], 0) / (target_pos[sp]["pakan"] + eps)
            rel_ikan = max(target_pos[sp]["ikan"] - cur_pos[sp]["ikan"], 0) / (target_pos[sp]["ikan"] + eps)
            rel_n = max(target_n[sp] - cur_n[sp], 0) / (target_n[sp] + eps)
            score = (3.0 * rel_pakan * s["pakan_pos"]
                     + 2.0 * rel_ikan * s["ikan_pos"]
                     + 0.5 * rel_n * s["n"])
            if best_score is None or score > best_score:
                best, best_score = sp, score
        assign[sid] = best
        cur_n[best] += s["n"]
        for l in LABELS:
            cur_pos[best][l] += s[f"{l}_pos"]

    for sid, sp in assign.items():
        for r in sess[sid]["rows"]:
            r["split"] = sp
    return usable, assign, sess


def report(usable):
    by = defaultdict(lambda: {"n": 0, **{f"{l}": 0 for l in LABELS}, "sess": set()})
    for r in usable:
        b = by[r["split"]]
        b["n"] += 1
        b["sess"].add(r["session_id"])
        for l in LABELS:
            b[l] += int(r[l])
    print("\n=== BALANCE PER SPLIT ===")
    print(f"{'split':6} {'n':>4} {'sesi':>5} {'ikan':>10} {'pakan':>11}")
    for sp in ["train", "val", "test"]:
        b = by[sp]
        ip = f"{b['ikan']} ({b['ikan']/max(b['n'],1)*100:.0f}%)"
        pp = f"{b['pakan']} ({b['pakan']/max(b['n'],1)*100:.0f}%)"
        print(f"{sp:6} {b['n']:>4} {len(b['sess']):>5} {ip:>10} {pp:>11}")
    # cek tidak ada session bocor lintas split
    seen = {}
    leak = 0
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

    fields = ["filename", "split", "ikan", "pakan", "session_id", "day", "mean_luma"]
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
        prefix = out_dir.name  # samakan folder dalam-zip dengan --out-dir (mis. cv_v2)
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(manifest, f"{prefix}/labels_clean.csv")
            for r in usable:
                z.write(img_out / r["filename"], f"{prefix}/images/{r['filename']}")
        mb = zpath.stat().st_size / 1e6
        print(f"Bundle upload   : {zpath} ({mb:.1f} MB) -> upload ini ke Colab/Edge Impulse")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labels", default="datasets/labeled/cv/labels.csv")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    ap.add_argument("--out-dir", default="datasets/cv_v1")
    ap.add_argument("--train", type=float, default=0.70)
    ap.add_argument("--val", type=float, default=0.15)
    ap.add_argument("--test", type=float, default=0.15)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--no-zip", action="store_true")
    args = ap.parse_args()

    labels_path = Path(args.labels)
    img_dir = Path(args.img_dir)
    if not labels_path.exists():
        sys.exit(f"Manifest tidak ada: {labels_path}")
    if not img_dir.is_dir():
        sys.exit(f"Folder gambar tidak ada: {img_dir}")

    total_frac = args.train + args.val + args.test
    if abs(total_frac - 1.0) > 1e-6:
        sys.exit(f"train+val+test harus = 1.0 (sekarang {total_frac})")

    usable, missing_file, unlabeled, drop_buang = load_rows(labels_path, img_dir)

    print("=== VALIDASI ===")
    print(f"Usable (file ada, buang!=1) : {len(usable)}")
    print(f"Dibuang buang=1             : {len(drop_buang)}")
    print(f"CSV tanpa file (diabaikan)  : {len(missing_file)}", missing_file[:5])
    print(f"File belum dilabel          : {len(unlabeled)}", unlabeled[:5])
    if unlabeled:
        print("  [!] Ada file tanpa label — pertimbangkan melabeli atau hapus dari folder.")

    fracs = {"train": args.train, "val": args.val, "test": args.test}
    usable, assign, sess = grouped_stratified_split(usable, fracs, args.seed)
    report(usable)

    # variasi data: rentang luma & sebaran hari
    lumas = [int(r["mean_luma"]) for r in usable]
    days = sorted({r["day"] for r in usable})
    print("\n=== VARIASI DATA ===")
    print(f"Hari unik       : {len(days)} ({days[0]} .. {days[-1]})")
    print(f"Sesi unik       : {len({r['session_id'] for r in usable})}")
    print(f"mean_luma       : min={min(lumas)} max={max(lumas)} "
          f"avg={sum(lumas)/len(lumas):.0f}")
    print("Catatan: dataset kecil & siang-hari saja. Augmentasi (flip/brightness/"
          "contrast/zoom) WAJIB di notebook untuk menambah variasi efektif.")

    write_outputs(usable, Path(args.out_dir), img_dir, not args.no_zip)
    print("\nSelesai. Upload bundle ke Colab lalu jalankan notebooks/sinila_cv_node3_train.ipynb")


if __name__ == "__main__":
    main()
