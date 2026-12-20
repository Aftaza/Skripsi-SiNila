"""Grafik Bab 6.1.7: Gambar 6.7 (pakan per hari) dan Gambar 6.8 (lintasan isyarat per dosis).
Jalankan dari root workspace: python laporan/buat_grafik_bab6.py
"""
import csv
from collections import defaultdict
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

# Carlito = padanan metrik Calibri (font naskah FILKOM); dipasang di ~/.local/share/fonts.
for _f in Path.home().glob(".local/share/fonts/carlito/*.ttf"):
    font_manager.fontManager.addfont(str(_f))

ROOT = Path(__file__).resolve().parent.parent
CSV = ROOT / "real-export-2026-07-27_2026-08-02-20260916-0918/csv/06_sesi_rinci.csv"
OUT = ROOT / "laporan/image/charts"
GRAM_PER_DOSIS = 18.5
BIRU, ORANYE, INK, INK2, GRID = "#2a78d6", "#eb6834", "#0b0b0b", "#52514e", "#e4e3df"

plt.rcParams.update({
    # Lebar gambar = lebar teks A4 FILKOM (14 cm = 5,51 in) agar huruf tercetak pada ukuran aslinya.
    "font.family": ["Carlito", "DejaVu Sans"], "font.size": 11, "axes.titlesize": 11, "axes.labelsize": 11,
    "xtick.labelsize": 10.5, "ytick.labelsize": 10.5, "legend.fontsize": 10.5, "axes.edgecolor": INK2,
    "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2,
    "axes.spines.top": False, "axes.spines.right": False,
})


def fmt(x):
    return f"{x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def gambar_6_4():
    gram, mode = defaultdict(float), {}
    with open(CSV, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            h = int(r["hari_ke"])
            gram[h] += int(r["dosis_keluar"]) * GRAM_PER_DOSIS
            mode[h] = r["mode"]
    hari = sorted(gram)
    assert round(sum(gram.values()), 2) == 980.50  # Tabel 6.13

    fig, ax = plt.subplots(figsize=(5.51, 3.7), dpi=300)
    for h in hari:
        b = mode[h] == "baseline"
        ax.bar(h, gram[h], width=0.62, color=BIRU if b else ORANYE,
               hatch=None if b else "///", edgecolor="white", linewidth=0.8, zorder=2)
        ax.text(h, gram[h] + 4, fmt(gram[h]), ha="center", va="bottom", fontsize=10.5, color=INK)
    ax.axhline(166.5, color=INK2, ls="--", lw=1, zorder=1)
    ax.set_xticks(hari, [f"{h}\n{'B' if mode[h] == 'baseline' else 'A'}" for h in hari])
    ax.set_xlabel("Hari ke- / mode")
    ax.set_ylabel("Pakan dikeluarkan per hari (g)")
    ax.set_ylim(0, 195)
    ax.yaxis.grid(True, color=GRID, lw=0.8, zorder=0)
    ax.legend(handles=[
        plt.Rectangle((0, 0), 1, 1, color=BIRU, label="Baseline (B)"),
        plt.Rectangle((0, 0), 1, 1, facecolor=ORANYE, hatch="///", edgecolor="white", label="Adaptif (A)"),
        plt.Line2D([], [], color=INK2, ls="--", lw=1, label="Batas atas 166,50 g/hari"),
    ], loc="upper center", bbox_to_anchor=(0.5, -0.36), ncol=2, frameon=False, fontsize=10.5)
    fig.tight_layout()
    fig.savefig(OUT / "gambar-6-4-pakan-per-hari.png", bbox_inches="tight", pad_inches=0.05)


def gambar_6_5():
    # Angka dari Tabel 6.16b (raw_appetite_logs + raw_leftover_logs, hari baseline)
    tinggi, sedang, rendah = [11, 6, 0], [0, 5, 4], [0, 0, 6]
    cek, sisa = [12, 12, 11], [0, 0, 9]
    assert sum(tinggi + sedang + rendah) == 32 and sum(cek) == 35 and sum(sisa) == 9
    x = [1, 2, 3]
    fig, (a, b) = plt.subplots(1, 2, figsize=(5.51, 3.6), dpi=300)

    bawah = [0, 0, 0]
    for nilai, warna, label, teks in ((tinggi, "#184f95", "TINGGI", "white"),
                                      (sedang, "#3987e5", "SEDANG", "white"),
                                      (rendah, "#86b6ef", "RENDAH", INK)):
        a.bar(x, nilai, bottom=bawah, width=0.6, color=warna, edgecolor="white", linewidth=1.5,
              label=label, zorder=2)
        for i, v in enumerate(nilai):
            if v:
                a.text(x[i], bawah[i] + v / 2, str(v), ha="center", va="center", fontsize=10.5, color=teks)
        bawah = [p + q for p, q in zip(bawah, nilai)]
    a.set_title("(a) Status appetite", fontsize=11, color=INK, loc="left")
    a.set_ylabel("Jumlah rekaman")
    a.set_ylim(0, 13)
    a.set_yticks(range(0, 13, 2))

    manual = [8, 8, 10]  # pelet terlihat menurut label manual (Tabel 6.6c, hari baseline)
    persen = [100 * s / c for s, c in zip(sisa, cek)]
    persen_m = [100 * m / c for m, c in zip(manual, cek)]
    w = 0.36
    b.bar([v - w / 2 for v in x], persen_m, width=w, color="#b9b8b3", edgecolor="white", zorder=2,
          label="Pelet terlihat (manual)")
    b.bar([v + w / 2 for v in x], persen, width=w, color=ORANYE, edgecolor="white", zorder=2,
          label="Terdeteksi sistem")
    for i in range(3):
        for dx, v, t in ((-w / 2, persen_m[i], f"{manual[i]}/{cek[i]}"), (w / 2, persen[i], f"{sisa[i]}/{cek[i]}")):
            b.text(x[i] + dx, v + 2, t, ha="center", va="bottom", rotation=90, fontsize=10, color=INK)
    b.set_title("(b) Sisa pakan", fontsize=11, color=INK, loc="left")
    b.legend(loc="upper center", bbox_to_anchor=(0.5, -0.2), ncol=1, frameon=False, fontsize=10, handlelength=1.2)
    b.set_ylabel("Persen pemeriksaan (%)")
    b.set_ylim(0, 118)
    b.set_yticks([0, 25, 50, 75, 100])

    for ax in (a, b):
        ax.set_xticks(x)
        ax.set_xlabel("Sesudah dosis ke-")
        ax.yaxis.grid(True, color=GRID, lw=0.8, zorder=0)
    a.legend(loc="upper center", bbox_to_anchor=(0.5, -0.2), ncol=3, frameon=False, fontsize=10,
             handlelength=1.2, columnspacing=0.8)
    fig.tight_layout()
    fig.savefig(OUT / "gambar-6-5-lintasan-isyarat-per-dosis.png", bbox_inches="tight", pad_inches=0.05)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    gambar_6_4()
    gambar_6_5()
    print("OK", OUT)
