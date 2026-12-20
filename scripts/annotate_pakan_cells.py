#!/usr/bin/env python3
"""
annotate_pakan_cells.py — GUI anotasi sel pakan (grid 8x6) untuk patch classifier
backend (ADR-004). Pengganti pengisian manual CSV: tinggal KLIK sel yang berisi
pelet pada tiap gambar.

Alur:
  - Membaca template `datasets/labeled/pakan_cells/labels_pakan_cells.csv`
    (dibuat `prepare_pakan_cells.py`) — anotasi lama dimuat, jadi bisa resume.
  - Gambar diambil dari `datasets/clean_xga_day/` dan digambar grid 8x6 +
    nomor sel secara langsung (bukan file overlay statis).
  - KLIK sel = toggle pelet (merah). Bisa lebih dari satu sel.
  - Panel kanan menampilkan ZOOM 2x sel yang sedang di-hover (membantu melihat
    pelet kecil), info progres, dan tombol.
  - CSV di-autosave setiap kali pindah gambar / toggle (tulis atomik).

Kontrol:
  Klik kiri      : toggle sel pelet
  -> / D / Next  : gambar berikutnya          <- / A / Prev : sebelumnya
  N              : lompat ke gambar berikutnya yang BELUM dianotasi
  X              : tandai "-" (sudah dicek, tidak ada pelet terlihat)
  C              : bersihkan pilihan frame ini (kembali ke belum-dianotasi)
  Esc            : simpan & keluar

Konvensi kolom `cells_pakan` (sama dengan prepare_pakan_cells.py):
  "11,12,19" = sel berpelet;  "-" = dicek tak ada pelet;  "" = belum dikerjakan.

Pemakaian:
  python scripts/annotate_pakan_cells.py
  python scripts/annotate_pakan_cells.py --csv ... --img-dir ...
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
import tempfile
import tkinter as tk
from pathlib import Path

try:
    from PIL import Image, ImageTk
except ImportError:
    sys.exit("Pillow belum terpasang. Jalankan: python -m pip install Pillow")

XGA = (1024, 768)
COLS, ROWS = 8, 6
N_CELLS = COLS * ROWS


def parse_cells(value: str) -> set[int] | None:
    """'11,12,19' -> {11,12,19}; '-' -> set() ; '' -> None (belum dikerjakan)."""
    v = value.strip()
    if v == "":
        return None
    if v == "-":
        return set()
    out = set()
    for tok in v.split(","):
        tok = tok.strip()
        if tok.isdigit() and 1 <= int(tok) <= N_CELLS:
            out.add(int(tok))
    return out


def serialize_cells(cells: set[int] | None) -> str:
    if cells is None:
        return ""
    if not cells:
        return "-"
    return ",".join(str(c) for c in sorted(cells))


class Annotator:
    def __init__(self, root: tk.Tk, csv_path: Path, img_dir: Path):
        self.root = root
        self.csv_path = csv_path
        self.img_dir = img_dir

        with csv_path.open(encoding="utf-8") as f:
            reader = csv.DictReader(f)
            self.fields = reader.fieldnames or ["filename", "cells_pakan", "session_id", "day"]
            self.rows = list(reader)
        if not self.rows:
            sys.exit(f"CSV kosong: {csv_path}")
        self.cells: list[set[int] | None] = [parse_cells(r["cells_pakan"]) for r in self.rows]

        # Skala tampilan menyesuaikan layar (panel kanan ~300 px)
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        self.scale = min(1.0, (sw - 340) / XGA[0], (sh - 130) / XGA[1])
        self.cw = XGA[0] * self.scale / COLS   # lebar sel di layar (float, anti-drift)
        self.ch = XGA[1] * self.scale / ROWS
        self.disp_w, self.disp_h = round(XGA[0] * self.scale), round(XGA[1] * self.scale)

        root.title("SiNila — Anotasi Sel Pakan (grid 8x6)")
        main = tk.Frame(root); main.pack(fill="both", expand=True)

        self.canvas = tk.Canvas(main, width=self.disp_w, height=self.disp_h,
                                highlightthickness=0, cursor="crosshair")
        self.canvas.grid(row=0, column=0, rowspan=2, padx=4, pady=4)
        self.canvas.bind("<Button-1>", self.on_click)
        self.canvas.bind("<Motion>", self.on_motion)

        side = tk.Frame(main); side.grid(row=0, column=1, sticky="n", padx=6, pady=4)
        tk.Label(side, text="Zoom 2x sel (hover):").pack(anchor="w")
        self.zoom_label = tk.Label(side, bd=1, relief="sunken")
        self.zoom_label.pack()
        self.info = tk.Label(side, justify="left", anchor="w", font=("Consolas", 10))
        self.info.pack(fill="x", pady=(8, 4))

        btns = tk.Frame(side); btns.pack(fill="x", pady=4)
        tk.Button(btns, text="<- Prev (A)", command=lambda: self.goto(self.idx - 1)).pack(side="left", expand=True, fill="x")
        tk.Button(btns, text="Next (D) ->", command=lambda: self.goto(self.idx + 1)).pack(side="left", expand=True, fill="x")
        tk.Button(side, text="Belum dianotasi berikutnya (N)", command=self.next_todo).pack(fill="x", pady=2)
        tk.Button(side, text="Tandai TIDAK ada pelet  (X)", command=self.mark_none).pack(fill="x", pady=2)
        tk.Button(side, text="Bersihkan frame ini  (C)", command=self.clear_frame).pack(fill="x", pady=2)
        tk.Button(side, text="Simpan (autosave aktif)", command=self.save).pack(fill="x", pady=(10, 2))
        self.legend = tk.Label(side, justify="left", anchor="w", fg="#666",
                               text="Klik sel = toggle pelet (merah)\n"
                                    "\"-\" = dicek, tanpa pelet\n"
                                    "kosong = belum dikerjakan\n"
                                    "Esc = simpan & keluar")
        self.legend.pack(fill="x", pady=(12, 0))

        for key in ("<Right>", "<d>", "<D>"):
            root.bind(key, lambda e: self.goto(self.idx + 1))
        for key in ("<Left>", "<a>", "<A>"):
            root.bind(key, lambda e: self.goto(self.idx - 1))
        for key in ("<n>", "<N>"):
            root.bind(key, lambda e: self.next_todo())
        for key in ("<x>", "<X>"):
            root.bind(key, lambda e: self.mark_none())
        for key in ("<c>", "<C>"):
            root.bind(key, lambda e: self.clear_frame())
        root.bind("<Escape>", lambda e: self.quit())
        root.protocol("WM_DELETE_WINDOW", self.quit)

        self.img_full: Image.Image | None = None
        self.tk_img = None
        self.tk_zoom = None
        self.hover_cell = 0

        # Mulai dari frame pertama yang belum dianotasi (resume)
        self.idx = next((i for i, c in enumerate(self.cells) if c is None), 0)
        self.load_frame()

    # ---------------- navigasi & state ----------------
    def goto(self, idx: int):
        if 0 <= idx < len(self.rows):
            self.save()
            self.idx = idx
            self.load_frame()

    def next_todo(self):
        order = list(range(self.idx + 1, len(self.rows))) + list(range(0, self.idx))
        for i in order:
            if self.cells[i] is None:
                self.goto(i)
                return
        self.update_info(extra="SEMUA frame sudah dianotasi!")

    def mark_none(self):
        self.cells[self.idx] = set()
        self.save()
        self.redraw_overlay()

    def clear_frame(self):
        self.cells[self.idx] = None
        self.save()
        self.redraw_overlay()

    def on_click(self, ev):
        c = min(COLS - 1, max(0, int(ev.x / self.cw)))
        r = min(ROWS - 1, max(0, int(ev.y / self.ch)))
        cell = r * COLS + c + 1
        cur = self.cells[self.idx]
        cur = set() if cur is None else set(cur)
        if cell in cur:
            cur.discard(cell)
        else:
            cur.add(cell)
        self.cells[self.idx] = cur
        self.save()
        self.redraw_overlay()

    def on_motion(self, ev):
        c = min(COLS - 1, max(0, int(ev.x / self.cw)))
        r = min(ROWS - 1, max(0, int(ev.y / self.ch)))
        cell = r * COLS + c + 1
        if cell != self.hover_cell and self.img_full is not None:
            self.hover_cell = cell
            cw_full, ch_full = XGA[0] // COLS, XGA[1] // ROWS
            x0, y0 = c * cw_full, r * ch_full
            crop = self.img_full.crop((x0, y0, x0 + cw_full, y0 + ch_full))
            crop = crop.resize((256, 256), Image.LANCZOS)
            self.tk_zoom = ImageTk.PhotoImage(crop)
            self.zoom_label.config(image=self.tk_zoom, text=f"sel {cell}", compound="top")
            self.update_info()

    # ---------------- render ----------------
    def load_frame(self):
        fname = self.rows[self.idx]["filename"]
        path = self.img_dir / fname
        self.canvas.delete("all")
        if not path.exists():
            self.img_full = None
            self.canvas.create_text(self.disp_w // 2, self.disp_h // 2,
                                    text=f"FILE HILANG:\n{fname}", fill="red")
            self.update_info()
            return
        self.img_full = Image.open(path).convert("RGB")
        if self.img_full.size != XGA:
            self.img_full = self.img_full.resize(XGA)
        disp = self.img_full.resize((self.disp_w, self.disp_h), Image.BILINEAR)
        self.tk_img = ImageTk.PhotoImage(disp)
        self.canvas.create_image(0, 0, anchor="nw", image=self.tk_img, tags="img")
        self.redraw_overlay()

    def redraw_overlay(self):
        self.canvas.delete("grid")
        for c in range(1, COLS):
            x = c * self.cw
            self.canvas.create_line(x, 0, x, self.disp_h, fill="#ffe600", tags="grid")
        for r in range(1, ROWS):
            y = r * self.ch
            self.canvas.create_line(0, y, self.disp_w, y, fill="#ffe600", tags="grid")
        cells = self.cells[self.idx] or set()
        for idx0 in range(N_CELLS):
            r, c = divmod(idx0, COLS)
            x0, y0 = c * self.cw, r * self.ch
            n = idx0 + 1
            if n in cells:
                self.canvas.create_rectangle(x0, y0, x0 + self.cw, y0 + self.ch,
                                             fill="red", stipple="gray25",
                                             outline="red", width=2, tags="grid")
            self.canvas.create_text(x0 + 4, y0 + 3, anchor="nw", text=str(n),
                                    fill="#ff5050" if n in cells else "#ffe600",
                                    font=("Arial", max(9, int(11 * self.scale)), "bold"),
                                    tags="grid")
        self.update_info()

    def update_info(self, extra: str = ""):
        r = self.rows[self.idx]
        cells = self.cells[self.idx]
        status = "BELUM" if cells is None else ("- (tanpa pelet)" if not cells
                                                else serialize_cells(cells))
        done = sum(1 for c in self.cells if c is not None)
        self.info.config(text=(
            f"[{self.idx + 1}/{len(self.rows)}]  selesai: {done}\n"
            f"{r['filename']}\n"
            f"hari: {r['day']}  sesi: {r['session_id']}\n"
            f"sel pelet: {status}\n{extra}"))

    # ---------------- persist ----------------
    def save(self):
        for row, cells in zip(self.rows, self.cells):
            row["cells_pakan"] = serialize_cells(cells)
        fd, tmp = tempfile.mkstemp(dir=str(self.csv_path.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, fieldnames=self.fields)
                w.writeheader()
                w.writerows(self.rows)
            os.replace(tmp, self.csv_path)
        except Exception:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise

    def quit(self):
        self.save()
        self.root.destroy()


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", default="datasets/labeled/pakan_cells/labels_pakan_cells.csv")
    ap.add_argument("--img-dir", default="datasets/clean_xga_day")
    args = ap.parse_args()

    csv_path = Path(args.csv)
    if not csv_path.exists():
        sys.exit(f"CSV tidak ada: {csv_path} — jalankan prepare_pakan_cells.py dulu.")
    root = tk.Tk()
    Annotator(root, csv_path, Path(args.img_dir))
    root.mainloop()


if __name__ == "__main__":
    main()
