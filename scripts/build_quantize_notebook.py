#!/usr/bin/env python3
"""
build_quantize_notebook.py — Generator notebook KUANTISASI-SAJA (PTQ) model ikan edge.

Menghasilkan: notebooks/sinila_ikan_quantize.ipynb

Tujuan: mengkuantisasi ulang model `ikan` ke int8 (full-integer PTQ) TANPA training ulang.
Sumber = **SavedModel float** yang diekspor Bagian A (`model_float_savedmodel/` di dalam
`sinila_cv_artifacts.zip`). TFLite tidak bisa PTQ dari `.tflite` float, maka dipakai SavedModel.

Dipakai untuk iterasi cepat: coba ukuran representative-dataset / cek drift / regenerasi
`model_int8.tflite` + `model_int8.h` untuk firmware, hitungan detik (bukan ~20 menit training).

Tidak butuh Keras/tfmot (pakai `from_saved_model`), tidak butuh GPU.
"""

from __future__ import annotations

import json
from pathlib import Path

cells = []
def md(s): cells.append(("markdown", s.strip("\n")))
def code(s): cells.append(("code", s.strip("\n")))


md(r'''
# SiNila — Kuantisasi int8 (PTQ) Model `ikan` — TANPA Training Ulang

Mengubah **SavedModel float** (hasil Bagian A) menjadi **int8 full-integer** untuk ESP32,
lalu evaluasi + ekspor `model_int8.tflite` / `model_int8.h` / `metrics.json`.

**Kenapa notebook terpisah:** PTQ butuh model asli (SavedModel), bukan `.tflite`. Bagian A kini
menyimpan `model_float_savedmodel/` di dalam `sinila_cv_artifacts.zip`. Dengan ini, iterasi
kuantisasi (ukuran rep-dataset, cek drift) cukup detik, tak perlu latih ulang.

**Temuan yang mendasari (gap cv-v3-ikan-int8-collapse-shortcut):** PTQ sehat asalkan pakai
**graf datar** + **representative dataset besar** (>=500). QAT tak dipakai (memburuk di data kecil).

Butuh 2 upload: `sinila_cv_artifacts.zip` (berisi SavedModel) + `cv_ikan_v2.zip` (dataset).
''')

code(r'''
import os, sys, json, zipfile, glob
import numpy as np
import tensorflow as tf
print("TensorFlow:", tf.__version__)
SEED = 42; np.random.seed(SEED)

CFG = {"IMG": 96, "CH": 3, "REP_N": 500, "OUT": "/content/quant_out"}
os.makedirs(CFG["OUT"], exist_ok=True)
''')

md(r'''
## 1 - Upload artifact + dataset
Jalankan sel, pilih **`sinila_cv_artifacts.zip`** lalu **`cv_ikan_v2.zip`** (boleh sekaligus).
''')

code(r'''
from google.colab import files
up = files.upload()          # pilih kedua zip
for name in up:
    with zipfile.ZipFile(name) as z:
        z.extractall("/content")
    print("ekstrak:", name)

# Cari SavedModel float (folder berisi saved_model.pb)
cand = glob.glob("/content/**/saved_model.pb", recursive=True)
assert cand, "model_float_savedmodel/ tak ditemukan — pastikan re-run Bagian A yang baru (menyimpan SavedModel)."
SAVEDMODEL_DIR = os.path.dirname(cand[0])
FLOAT_TFLITE_REF = (glob.glob("/content/**/model_float.tflite", recursive=True) or [None])[0]

# Dataset cv_ikan_v2
IMG_DIR = (glob.glob("/content/**/cv_ikan_v2/images", recursive=True) or
           glob.glob("/content/cv_ikan_v2/images"))[0]
CSV = (glob.glob("/content/**/cv_ikan_v2/labels_clean.csv", recursive=True) or
       glob.glob("/content/cv_ikan_v2/labels_clean.csv"))[0]
print("SavedModel :", SAVEDMODEL_DIR)
print("float ref  :", FLOAT_TFLITE_REF)
print("dataset    :", IMG_DIR)
''')

code(r'''
import pandas as pd
df = pd.read_csv(CSV)
df["path"] = df["filename"].apply(lambda f: os.path.join(IMG_DIR, f))
assert df["path"].apply(os.path.isfile).all(), "ada gambar hilang"

IMG, CH = CFG["IMG"], CFG["CH"]
def decode(path):
    raw = tf.io.read_file(path)
    im = tf.io.decode_jpeg(raw, channels=1)                 # grayscale (sumber kamera)
    im = tf.image.resize(im, [IMG, IMG], method="bilinear")
    if CH == 3:
        im = tf.image.grayscale_to_rgb(tf.cast(tf.round(im), tf.uint8))
    return tf.cast(tf.round(tf.cast(im, tf.float32)), tf.uint8).numpy()  # [0,255]

def load(split):
    sub = df[df.split == split]
    X = np.stack([decode(p) for p in sub["path"].values]).astype("uint8")
    y = sub["ikan"].values.astype("int32")
    return X, y
X_train, _ = load("train")
X_test, y_test = load("test")
print("train:", X_train.shape, "test:", X_test.shape, "ikan+ test:", int(y_test.sum()))
''')

md(r'''
## 2 - Konversi PTQ int8 (full-integer, input/output int8)
Normalisasi ada di dalam graph (Rescaling) -> input TFLite = **piksel mentah [0,255]**; firmware tak berubah.
''')

code(r'''
def rep_gen():
    n = min(len(X_train), CFG["REP_N"])
    for i in range(n):
        yield [X_train[i:i+1].astype("float32")]

conv = tf.lite.TFLiteConverter.from_saved_model(SAVEDMODEL_DIR)
conv.optimizations = [tf.lite.Optimize.DEFAULT]
conv.representative_dataset = rep_gen
conv.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
conv.inference_input_type = tf.int8
conv.inference_output_type = tf.int8
int8_model = conv.convert()

INT8_TFLITE = os.path.join(CFG["OUT"], "model_int8.tflite")
open(INT8_TFLITE, "wb").write(int8_model)
print("int8 PTQ:", round(len(int8_model)/1024, 1), "KB @ rep_n=", min(len(X_train), CFG["REP_N"]))
''')

md(r'''
## 3 - Evaluasi int8 + drift vs float
''')

code(r'''
from sklearn.metrics import roc_auc_score, precision_recall_fscore_support

def tflite_probs(model_path, is_int8):
    it = tf.lite.Interpreter(model_path=model_path); it.allocate_tensors()
    ind = it.get_input_details()[0]; outd = it.get_output_details()[0]
    out = []
    for i in range(len(X_test)):
        x = X_test[i:i+1].astype("float32")
        if is_int8:
            s, zp = ind["quantization"]; x = np.round(x/s + zp).astype(np.int8)
        it.set_tensor(ind["index"], x); it.invoke()
        o = it.get_tensor(outd["index"])[0].astype("float32")
        if is_int8:
            s, zp = outd["quantization"]; o = (o - zp) * s
        out.append(float(o.ravel()[0]))
    return np.array(out)

p_int8 = tflite_probs(INT8_TFLITE, True)
auc8 = roc_auc_score(y_test, p_int8)
best_t, best_f1 = 0.5, -1
for t in np.linspace(0.05, 0.95, 91):
    _, _, f1, _ = precision_recall_fscore_support(y_test, (p_int8 >= t).astype(int),
                                                  average="binary", zero_division=0)
    if f1 > best_f1: best_f1, best_t = f1, t
pr, rc, f1, _ = precision_recall_fscore_support(y_test, (p_int8 >= best_t).astype(int),
                                                average="binary", zero_division=0)
THR = round(float(best_t), 2)
print(f"[int8 PTQ] AUC={auc8:.3f} F1={f1:.3f} P={pr:.3f} R={rc:.3f} @thr={THR}")

drift = None
if FLOAT_TFLITE_REF:
    p_float = tflite_probs(FLOAT_TFLITE_REF, False)
    drift = float(np.mean(np.abs(p_int8 - p_float)))
    print(f"AUC float ref: {roc_auc_score(y_test, p_float):.3f} | drift|float-int8|={drift:.4f}")
    assert drift < 0.15, "PTQ drift besar — naikkan REP_N atau cek SavedModel."
frac_pos = float((p_int8 >= THR).mean())
assert 0.03 < frac_pos < 0.9, "int8 kolaps ke satu kelas!"
print("fraksi positif:", round(frac_pos, 3))
''')

md(r'''
## 4 - Ekspor `model_int8.h` + `metrics.json` + unduh
''')

code(r'''
def to_c_array(b, var="g_model"):
    out = [f"// SiNila CV Node 3 - ikan int8 PTQ (kuantisasi-saja)",
           "#include <cstdint>",
           f"const unsigned int {var}_len = {len(b)};",
           f"alignas(16) const unsigned char {var}[] = {{"]
    for i in range(0, len(b), 12):
        out.append("  " + ", ".join(f"0x{x:02x}" for x in b[i:i+12]) + ",")
    out.append("};")
    return "\n".join(out)

H_PATH = os.path.join(CFG["OUT"], "model_int8.h")
open(H_PATH, "w").write(to_c_array(int8_model))
metrics = {
    "source": "PTQ dari SavedModel (kuantisasi-saja, tanpa training)",
    "img_size": CFG["IMG"], "channels": CFG["CH"], "rep_n": min(len(X_train), CFG["REP_N"]),
    "test_metrics": {"ikan": {"precision": round(float(pr),3), "recall": round(float(rc),3),
                              "f1": round(float(f1),3), "auc": round(float(auc8),3),
                              "threshold": THR, "n_pos": int(y_test.sum())}},
    "int8_vs_float_mean_abs_prob": None if drift is None else round(drift, 4),
    "tflite_int8_bytes": len(int8_model),
    "tensor_arena_kb_estimate": int(len(int8_model)/1024 * 1.4 + 200),
}
open(os.path.join(CFG["OUT"], "metrics.json"), "w").write(json.dumps(metrics, indent=2))
print(json.dumps(metrics, indent=2))

Z = "/content/sinila_ikan_int8_ptq.zip"
with zipfile.ZipFile(Z, "w", zipfile.ZIP_DEFLATED) as z:
    for fn in ["model_int8.tflite", "model_int8.h", "metrics.json"]:
        z.write(os.path.join(CFG["OUT"], fn), fn)
from google.colab import files as _f
_f.download(Z)
print("Selesai:", Z)
''')

nb = {"cells": [], "metadata": {"accelerator": "GPU",
      "colab": {"provenance": [], "toc_visible": True},
      "kernelspec": {"display_name": "Python 3", "name": "python3"},
      "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
for ctype, src in cells:
    cell = {"cell_type": ctype, "metadata": {}, "source": src.splitlines(keepends=True)}
    if ctype == "code":
        cell["execution_count"] = None; cell["outputs"] = []
    nb["cells"].append(cell)

out = Path(__file__).resolve().parent.parent / "notebooks" / "sinila_ikan_quantize.ipynb"
out.write_text(json.dumps(nb, indent=1, ensure_ascii=False), encoding="utf-8")
print("Notebook ditulis:", out, "| cell:", len(cells))
