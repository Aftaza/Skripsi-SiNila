#!/usr/bin/env python3
"""Hitung angka Tabel 6.13-6.16 + uji beda dari satu folder ekspor trial.

Pemakaian:
    python laporan/hitung_statistik.py <folder-ekspor>

Membaca csv/t613_data_harian.csv (unit hari) dan csv/06_sesi_rinci.csv (unit sesi),
lalu mencetak blok angka siap tempel ke draft laporan.

Stdlib saja. Mann-Whitney exact dihitung dengan enumerasi penuh (n kecil, jadi
C(n1+n2, n1) murah); p Welch lewat fungsi beta tak lengkap, tanpa scipy.
"""
import csv
import sys
from itertools import combinations
from math import comb, exp, lgamma, log, sqrt
from pathlib import Path
from statistics import mean, stdev

GRAM_PER_DOSIS = 18.5  # rata-rata 10 ulangan kalibrasi 1 s (manual_kalibrasi_dispenser.csv)


# --- distribusi t: p dua-sisi = I_{df/(df+t^2)}(df/2, 1/2) ---------------------
def _betacf(a, b, x):
    tiny, eps = 1e-300, 3e-16
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 301):
        m2 = 2 * m
        for num in (m * (b - m) * x / ((qam + m2) * (a + m2)),
                    -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))):
            d = 1.0 + num * d
            d = 1.0 / (d if abs(d) > tiny else tiny)
            c = 1.0 + num / c
            if abs(c) < tiny:
                c = tiny
            h *= d * c
        if abs(d * c - 1.0) < eps:
            break
    return h


def _betainc(a, b, x):
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    front = exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * log(x) + b * log(1.0 - x))
    if x < (a + 1.0) / (a + b + 2.0):
        return front * _betacf(a, b, x) / a
    return 1.0 - front * _betacf(b, a, 1.0 - x) / b


def welch(a, b):
    """Kembalikan (t, df, p dua-sisi) untuk H0: mean(a) == mean(b)."""
    na, nb = len(a), len(b)
    va, vb = stdev(a) ** 2 / na, stdev(b) ** 2 / nb
    t = (mean(a) - mean(b)) / sqrt(va + vb)
    df = (va + vb) ** 2 / (va ** 2 / (na - 1) + vb ** 2 / (nb - 1))
    return t, df, _betainc(df / 2.0, 0.5, df / (df + t * t))


def mannwhitney_exact(a, b):
    """U untuk kelompok a, p satu-sisi dan dua-sisi lewat enumerasi penuh."""
    def U(xa, xb):
        return sum((x > y) + 0.5 * (x == y) for x in xa for y in xb)

    u_obs = U(a, b)
    pool = list(a) + list(b)
    n1, idx_all = len(a), range(len(pool))
    le = ge = total = 0
    for idx in combinations(idx_all, n1):
        s = set(idx)
        u = U([pool[i] for i in idx], [pool[i] for i in idx_all if i not in s])
        total += 1
        le += u <= u_obs
        ge += u >= u_obs
    p_one = min(le, ge) / total
    return u_obs, p_one, min(1.0, 2 * p_one)


# --- pembacaan ekspor ---------------------------------------------------------
def read_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def ringkas(nama, vals):
    sd = stdev(vals) if len(vals) > 1 else 0.0
    return (f"  {nama:9s} n={len(vals):2d}  rata={mean(vals):7.2f}  sd={sd:6.2f}  "
            f"min={min(vals):7.2f}  maks={max(vals):7.2f}")


def main(folder):
    csvdir = Path(folder) / "csv"
    hari = read_csv(csvdir / "t613_data_harian.csv")
    sesi = read_csv(csvdir / "06_sesi_rinci.csv")

    # Massa = dosis yang dikeluarkan orkestrator x massa per dosis hasil kalibrasi.
    # Kolom feed_grams/pakan_g tidak dipakai: nilainya tidak dapat ditelusuri ke
    # perhitungan terdokumentasi (durasi 1 s x 18,5 harus selalu 18,50 g).
    g = lambda r: int(r["dosis_keluar"]) * GRAM_PER_DOSIS
    sb = [g(r) for r in sesi if r["mode"] == "baseline"]
    sa = [g(r) for r in sesi if r["mode"] == "adaptive"]
    per_hari = {}
    for r in sesi:
        per_hari[(r["hari_ke"], r["mode"])] = per_hari.get((r["hari_ke"], r["mode"]), 0.0) + g(r)
    hb = [v for (h, m), v in sorted(per_hari.items(), key=lambda kv: int(kv[0][0])) if m == "baseline"]
    ha = [v for (h, m), v in sorted(per_hari.items(), key=lambda kv: int(kv[0][0])) if m == "adaptive"]
    db = [float(r["dosis_keluar"]) for r in sesi if r["mode"] == "baseline"]
    da = [float(r["dosis_keluar"]) for r in sesi if r["mode"] == "adaptive"]

    hemat = (mean(sb) - mean(sa)) / mean(sb) * 100.0

    print(f"\n=== {Path(folder).name} ===")
    print(f"\nPer HARI (unit analisis yang benar) - hari B={len(hb)}, A={len(ha)}")
    print(ringkas("baseline", hb))
    print(ringkas("adaptif", ha))
    print(f"  nilai adaptif : {', '.join(f'{v:.2f}' for v in ha)}")
    print(f"\nPer SESI - sesi B={len(sb)}, A={len(sa)}")
    print(ringkas("baseline", sb))
    print(ringkas("adaptif", sa))
    print(f"  dosis rata-rata: baseline {mean(db):.2f} / adaptif {mean(da):.2f} "
          f"dari dosis_maks {sesi[0]['dosis_maks_beku']}")
    print(f"\nPENGHEMATAN per sesi: {mean(sb) - mean(sa):.2f} g = {hemat:.2f} %")
    print(f"PENGHEMATAN per hari: {mean(hb) - mean(ha):.2f} g = "
          f"{(mean(hb) - mean(ha)) / mean(hb) * 100.0:.2f} %")

    print("\n--- Tabel 6.14b Uji beda takaran ---")
    t, df, p = welch(hb, ha)
    print(f"  Hari  Welch t        t={t:.3f}  df={df:.2f}  p2={p:.3f}")
    u, p1, p2 = mannwhitney_exact(ha, hb)
    print(f"  Hari  Mann-Whitney   U={u:.1f}  p1={p1:.4f}  p2={p2:.4f}  "
          f"(p2 terkecil yang mungkin = {2 / comb(len(hb) + len(ha), len(ha)):.4f})")
    t, df, p = welch(sb, sa)
    print(f"  Sesi  Welch t        t={t:.3f}  df={df:.2f}  p2={p:.3f}  [pseudoreplikasi]")

    print("\n--- Sisa pakan terdeteksi ---")
    for m, label in (("baseline", "B"), ("adaptive", "A")):
        det = sum(int(r["sisa_pakan_terdeteksi"]) for r in hari if r["mode"] == m)
        cek = sum(int(r["pemeriksaan_sisa_pakan"]) for r in hari if r["mode"] == m)
        print(f"  hari {label}: {det}/{cek} pemeriksaan = {det / cek * 100:.1f} %")

    print("\n--- Alasan berhenti sesi adaptif ---")
    alasan = [r["alasan_berhenti"] for r in sesi if r["mode"] == "adaptive"]
    for a in sorted(set(alasan), key=alasan.count, reverse=True):
        print(f"  {a:14s} {alasan.count(a):2d}  {alasan.count(a) / len(alasan) * 100:5.2f} %")
    cv = sum(alasan.count(a) for a in ("appetite_low", "leftover"))
    print(f"  -> digerakkan CV: {cv}/{len(alasan)} = {cv / len(alasan) * 100:.1f} %")
    print()
    return round(mean(sb), 2), round(mean(sa), 2), round(hemat, 2)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    hasil = main(sys.argv[1])
    # Cek runnable: angka ekspor LAPANGAN real-export 2026-07-27..08-02 (terverifikasi)
    # tangan terhadap t614a/t614b. Kalau logika di atas rusak, ini gagal keras.
    if "2026-07-27_2026-08-02" in sys.argv[1]:
        assert hasil == (53.96, 37.0, 31.43), f"cek gagal: {hasil}"
        print("cek runnable: OK (berbasis dosis keluar x 18,5 g)\n")
