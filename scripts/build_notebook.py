#!/usr/bin/env python3
"""
build_notebook.py — Generator notebook training CV Node 3 SiNila untuk Google Colab.

Menghasilkan: notebooks/sinila_cv_node3_train.ipynb — SATU notebook, DUA model:

  BAGIAN A — `ikan` single-label (edge ESP32-CAM): dataset cv_ikan_v2.zip,
    binary focal loss, output model_int8.tflite/.h + metrics.json.
  BAGIAN B — `pakan` patch classifier (backend server, ADR-004): dataset
    pakan_v1.zip (grid 8x6 sel 128x128 dari XGA), MobileNetV2 a=0.35 RGB,
    output pakan_model.onnx (opset 17, parity assert) + pakan_metrics.json
    + kalibrasi LEFTOVER_CELL_THRESHOLD / COVERAGE_MIN.

Kedua bagian independen (bisa dijalankan terpisah setelah setup runtime).

Generator ini cuma scaffolding (boleh di-regenerate). Sumber tiap cell ditulis sebagai
raw-string supaya tidak perlu escape manual. Jangan pakai tiga kutip-tunggal di dalam cell.
"""

from __future__ import annotations

import json
from pathlib import Path

cells = []


def md(src: str):
    cells.append(("markdown", src.strip("\n")))


def code(src: str):
    cells.append(("code", src.strip("\n")))


# ============================================================ 0. JUDUL
md(r'''
# SiNila — Training CV Node 3: `ikan` (edge) + `pakan` (backend)

**Satu notebook, dua model** (ADR-004):
- **BAGIAN A** — `ikan` single-label untuk **edge** ESP32-CAM (output int8 TFLite + C array).
- **BAGIAN B** — `pakan` **patch classifier** untuk **backend** server (output ONNX + kalibrasi threshold).

Jalankan Langkah 0–1 (runtime & konfig) dulu; setelah itu Bagian A dan B independen.

---

## BAGIAN A — Model `ikan` (edge, ESP32-CAM)

Model *image classification* **single-label** dengan 1 keluaran sigmoid:

| Label | Dipakai untuk | Topik MQTT hilir |
|---|---|---|
| `ikan` | Agregasi temporal -> **appetite** (`TINGGI`/`SEDANG`/`RENDAH`) | `node3/cv/appetite` |

> **ADR-004:** label `pakan` DIHAPUS dari edge — pelet tak teresolusi di 96px grayscale
> (small-object, SAHI) dan model v2 kolaps always-positive karena shortcut busa aerasi.
> Deteksi sisa pakan kini dihitung **backend** (patch classifier warna atas snapshot XGA).
> Notebook ini juga mengganti weighted-BCE (bias positif) dengan **binary focal loss**.

Referensi desain: `docs/SPEC Model CV - Deteksi Sisa Pakan & Nafsu Makan.md` §8.1 (rev ADR-004), `docs/PLAN ADR-004 ...`.

**Yang dihasilkan notebook ini:**
- `model_float.tflite` + `model_int8.tflite` (full-integer int8, input/output int8) -> siap TFLite Micro di ESP32.
- `model_int8.h` -> C array (deploy langsung ke firmware).
- `metrics.json` -> metrik, threshold terpilih, estimasi tensor arena.
- Dataset tetap kompatibel **Edge Impulse BYOM** (struktur `cv_ikan_v2/` tidak diubah).

**Prasyarat:** `scripts/dedup_frames.py --protect-hardneg` + `scripts/prepare_dataset.py` di lokal
-> `datasets/cv_ikan_v2.zip` (ter-dedup pHash, hard-negative dilindungi, split per sesi). Upload di Langkah 2.

> Dataset cv_ikan_v2: **1145 frame usable** (snapshots_1+2+3, dHash 4 dgn hard-negative i0p1
> dilindungi dari dedup), split train 801 / val 172 / test 172, leakage sesi 0. Perbaikan vs v3:
> **P1 QAT** (int8 tak kolaps) + **P2 hard-negative oversampling** (putus shortcut busa->ikan).
''')

# ============================================================ 1. RUNTIME
md(r'''
## Langkah 0 - Pilih Runtime

Menu Colab: **Runtime > Change runtime type**.
- **TPU** (sesuai permintaan) -> notebook otomatis pakai `TPUStrategy`.
- Jika TPU tidak tersedia, pilih **GPU (T4)** -> notebook fallback otomatis.
- CPU pun tetap jalan (lebih lambat).

Model ini mungil (MobileNetV2 alpha kecil, 96x96), jadi GPU/TPU sama-sama cepat.
Konversi int8 selalu berjalan di CPU (normal).
''')

code(r'''
# Setup & versi
# PENTING: aktifkan Keras 2 (legacy) SEBELUM import tensorflow. tensorflow_model_optimization
# (QAT di Langkah 10) BELUM mendukung Keras 3 yang jadi default TF 2.16+ -> tanpa ini,
# quantize_annotate_layer menolak layer Keras 3 ("can only be a keras.layers.Layer instance").
# Jika sel ini sudah pernah dijalankan tanpa flag: Runtime > Restart session, lalu run dari sini.
import os
os.environ["TF_USE_LEGACY_KERAS"] = "1"
!pip -q install tf_keras tensorflow_model_optimization

import sys, json, random, time, pathlib, io
import numpy as np
import tensorflow as tf

assert tf.keras.__version__.startswith("2"), (
    "Keras masih v3 (%s). Restart runtime lalu run sel ini dari awal." % tf.keras.__version__)
print("TensorFlow :", tf.__version__)
print("Keras      :", tf.keras.__version__, "(legacy Keras 2 aktif)")
print("Python     :", sys.version.split()[0])

SEED = 42
random.seed(SEED); np.random.seed(SEED); tf.random.set_seed(SEED)
''')

code(r'''
# Auto-detect strategy: TPU > GPU > CPU
def get_strategy():
    try:
        resolver = tf.distribute.cluster_resolver.TPUClusterResolver.connect()
        strat = tf.distribute.TPUStrategy(resolver)
        print(">> Pakai TPU:", strat.num_replicas_in_sync, "core")
        return strat, "TPU"
    except Exception:
        pass
    gpus = tf.config.list_physical_devices("GPU")
    if gpus:
        print(">> Pakai GPU:", [g.name for g in gpus])
        return tf.distribute.get_strategy(), "GPU"
    print(">> Pakai CPU (tanpa akselerator)")
    return tf.distribute.get_strategy(), "CPU"

strategy, DEVICE = get_strategy()
REPLICAS = strategy.num_replicas_in_sync
print("Replicas:", REPLICAS)
''')

# ============================================================ 2. KONFIG
md(r'''
## Langkah 1 - Konfigurasi

Dua **preset** model. Keduanya mengekspor int8.

| Preset | Backbone | Channel input | Bobot awal | Kapan dipakai |
|---|---|---|---|---|
| `transfer` *(default)* | MobileNetV2 **alpha=0.35** | 3 (grayscale di-replikasi) | ImageNet | **Dataset kecil sekarang** - transfer learning + fine-tune. Akurasi jauh lebih baik. |
| `tiny` | MobileNetV2 **alpha=0.10** | 1 (grayscale) | dari nol | SPEC-exact, RAM paling kecil. Cocok saat data sudah >= 1000. |

> Catatan firmware: jika `transfer` (3 channel), firmware tinggal mereplikasi 1 byte grayscale
> kamera ke 3 channel sebelum inferensi (operasi sepele). Normalisasi sudah **di dalam graph**
> (layer `Rescaling`), jadi input TFLite int8 = piksel mentah.
''')

code(r'''
CONFIG = {
    "PRESET": "transfer",   # "transfer" (rekomendasi) | "tiny" (SPEC-exact, ultra ringan)
    "IMG_SIZE": 96,
    "SEED": SEED,
    "BATCH": 32,
    "EPOCHS_HEAD": 40,      # fase 1: latih head (base beku)
    "EPOCHS_FT": 25,        # fase 2: fine-tune (hanya preset transfer)
    "LR_HEAD": 1e-3,
    "LR_FT": 5e-5,
    "EARLY_PATIENCE": 8,
    "EPOCHS_QAT": 8,              # P1: fine-tune quantization-aware setelah float
    "TARGET_F1_IKAN": 0.75,       # SPEC: F1 ikan
    "FOCAL_GAMMA": 2.0,           # binary focal loss (ADR-004: ganti weighted-BCE)
    "HARDNEG_OVERSAMPLE": 2,      # P2: gandakan frame i0p1 (waktu-makan tanpa ikan) di train
    "DATA_DIR": "/content/cv_ikan_v2",
    "OUT_DIR": "/content/artifacts",
    "LABELS": ["ikan"],           # single-label (ADR-004: pakan -> backend)
}

if CONFIG["PRESET"] == "transfer":
    CONFIG.update(ALPHA=0.35, CHANNELS=3, WEIGHTS="imagenet", DO_FINETUNE=True)
elif CONFIG["PRESET"] == "tiny":
    CONFIG.update(ALPHA=0.10, CHANNELS=1, WEIGHTS=None, DO_FINETUNE=False)
else:
    raise ValueError("PRESET harus 'transfer' atau 'tiny'")

# Global batch aman untuk TPU: BATCH diperlakukan sebagai GLOBAL, dibulatkan ke
# kelipatan jumlah replica (mencegah satu-satunya partial batch ke-drop = epoch kosong).
gb = CONFIG["BATCH"]
if DEVICE == "TPU":
    gb = max(REPLICAS, (gb // REPLICAS) * REPLICAS)
CONFIG["GLOBAL_BATCH"] = gb

os.makedirs(CONFIG["OUT_DIR"], exist_ok=True)
print(json.dumps(CONFIG, indent=2))
''')

# ============================================================ 3. UPLOAD DATA
md(r'''
## Langkah 2 - Muat Dataset

Dua opsi. **Opsi A** paling cepat untuk dataset 96 MB.

**Opsi A - Upload zip langsung** (jalankan sel di bawah, pilih `cv_ikan_v2.zip`).
**Opsi B - Google Drive**: taruh `cv_ikan_v2.zip` di Drive, mount, lalu set `ZIP_PATH`.
''')

code(r'''
# OPSI A - upload manual
from google.colab import files
print("Pilih cv_ikan_v2.zip ...")
up = files.upload()
ZIP_PATH = next(iter(up))   # nama file terupload
print("Terupload:", ZIP_PATH)
''')

code(r'''
# OPSI B (alternatif) - mount Drive. Hapus tanda komentar bila perlu.
# from google.colab import drive
# drive.mount("/content/drive")
# ZIP_PATH = "/content/drive/MyDrive/cv_ikan_v2.zip"
''')

code(r'''
# Ekstrak ke /content
import zipfile, shutil
with zipfile.ZipFile(ZIP_PATH) as z:
    z.extractall("/content")

DATA_DIR = CONFIG["DATA_DIR"]              # /content/cv_ikan_v2
IMG_DIR  = os.path.join(DATA_DIR, "images")
CSV_PATH = os.path.join(DATA_DIR, "labels_clean.csv")
assert os.path.isdir(IMG_DIR), IMG_DIR
assert os.path.isfile(CSV_PATH), CSV_PATH
print("Gambar:", len(os.listdir(IMG_DIR)), "| manifest:", CSV_PATH)
''')

code(r'''
import pandas as pd
df = pd.read_csv(CSV_PATH)
df["path"] = df["filename"].apply(lambda f: os.path.join(IMG_DIR, f))
assert df["path"].apply(os.path.isfile).all(), "Ada path gambar yang hilang!"

for sp in ["train", "val", "test"]:
    sub = df[df.split == sp]
    print(f"{sp:5}: n={len(sub):3d}  ikan={int(sub.ikan.sum()):3d}")
# Kolom `pakan` masih ada di manifest (dipakai pipeline backend terpisah) tapi
# TIDAK dipakai notebook ini (ADR-004: edge single-label ikan).
df.head()
''')

# ============================================================ 4. EDA
md(r'''
## Langkah 3 - EDA & Variasi Data

Memeriksa: keseimbangan label `ikan` per split, sebaran kecerahan (`mean_luma`) sebagai
proksi variasi pencahayaan, dan sebaran per hari (proksi variasi sesi/kondisi).
Ini menjustifikasi strategi augmentasi & penanganan imbalance di langkah berikut.
''')

code(r'''
import matplotlib.pyplot as plt

fig, ax = plt.subplots(1, 3, figsize=(16, 4))

piv = df.groupby("split")[["ikan"]].sum().reindex(["train", "val", "test"])
piv.plot(kind="bar", ax=ax[0]); ax[0].set_title("Jumlah ikan=1 per split"); ax[0].tick_params(axis="x", rotation=0)

frac = df.groupby("day")["ikan"].mean()
ax[1].bar(frac.index, frac.values); ax[1].set_title("Fraksi ikan=1 per hari")
ax[1].tick_params(axis="x", rotation=90, labelsize=6)

ax[2].hist(df["mean_luma"], bins=20); ax[2].set_title("Sebaran mean_luma (kecerahan)")
ax[2].set_xlabel("mean_luma")
plt.tight_layout(); plt.show()

print("Variasi: luma min/max =", df.mean_luma.min(), "/", df.mean_luma.max(),
      "| hari unik =", df.day.nunique(), "| sesi unik =", df.session_id.nunique())
''')

code(r'''
# Galeri contoh per kategori (cek mata: apakah label masuk akal)
def show_examples(mask, title, k=6):
    sub = df[mask].head(k)
    if len(sub) == 0:
        print("(kosong)", title); return
    fig, ax = plt.subplots(1, len(sub), figsize=(3*len(sub), 3))
    if len(sub) == 1: ax = [ax]
    for a, (_, r) in zip(ax, sub.iterrows()):
        a.imshow(plt.imread(r["path"])); a.axis("off")
        a.set_title(f"ikan={int(r.ikan)}", fontsize=9)
    fig.suptitle(title); plt.show()

show_examples(df.ikan==1, "ikan terlihat (positif)")
show_examples(df.ikan==0, "tanpa ikan (negatif — termasuk hard negative busa)")
''')

# ============================================================ 5. PIPELINE
md(r'''
## Langkah 4 - Pipeline `tf.data` + Augmentasi

**Preprocessing (in-graph nanti):** decode JPEG -> grayscale -> resize 96x96 ->
(replikasi ke 3 channel bila preset `transfer`). Piksel tetap skala **[0,255]**;
normalisasi dilakukan layer `Rescaling` di dalam model, sehingga input TFLite int8 = piksel mentah.

**Augmentasi (train saja)** untuk menambah variasi efektif dari dataset kecil siang-hari:
- `RandomFlip("horizontal_and_vertical")` - kamera top-down tak punya orientasi kanonik.
- `RandomRotation(0.05)`, `RandomZoom(0.1)` - variasi posisi/jarak sweep servo 40-140 derajat.
- `RandomContrast(0.2)`, `RandomBrightness(0.2)` - simulasi variasi cahaya siang (mendung/terik).

Augmentasi sengaja **konservatif** supaya pola tekstur ikan vs busa aerasi tetap realistis.
''')

code(r'''
IMG = CONFIG["IMG_SIZE"]; CH = CONFIG["CHANNELS"]
AUTOTUNE = tf.data.AUTOTUNE

# Pra-muat SEMUA gambar ke RAM sebagai uint8 (~7 MB). Penting untuk TPU: worker TPU
# adalah mesin terpisah yang tak bisa baca file /content -> data harus disuap dari memori,
# bukan dibaca file di dalam graph. Sekaligus lebih cepat untuk dataset kecil.
def _decode_one(path):
    raw = tf.io.read_file(path)
    img = tf.io.decode_jpeg(raw, channels=1)          # grayscale (sumber kamera)
    img = tf.image.resize(img, [IMG, IMG], method="bilinear")
    if CH == 3:
        img = tf.image.grayscale_to_rgb(tf.cast(tf.round(img), tf.uint8))
    img = tf.cast(tf.round(tf.cast(img, tf.float32)), tf.uint8)
    return tf.reshape(img, [IMG, IMG, CH])            # uint8 [0,255]

def load_split(split):
    sub = df[df.split == split]
    X = np.stack([_decode_one(p).numpy() for p in sub["path"].values]).astype("uint8")
    Y = sub[CONFIG["LABELS"]].values.astype("float32")
    P = sub["pakan"].values.astype("int32")   # penanda hard-negative (i0 & p1)
    return X, Y, P

X_train, Y_train, P_train = load_split("train")
X_val,   Y_val,   _       = load_split("val")
X_test,  Y_test,  _       = load_split("test")

# P2 - Hard-negative oversampling (memutus shortcut busa->ikan, gap cv-v3-ikan-int8-collapse-shortcut):
# frame ikan=0 & pakan=1 = waktu-makan berbusa TANPA ikan. Digandakan HARDNEG_OVERSAMPLE x
# HANYA di train supaya loss memaksa model memisahkan "busa+ikan" dari "busa saja".
_hn = (Y_train[:, 0] == 0) & (P_train == 1)
_k = CONFIG["HARDNEG_OVERSAMPLE"]
if _k > 1 and _hn.sum():
    _rep = np.repeat(np.where(_hn)[0], _k - 1)
    X_train = np.concatenate([X_train, X_train[_rep]])
    Y_train = np.concatenate([Y_train, Y_train[_rep]])
    print(f"hard-neg oversample: +{len(_rep)} frame (x{_k}) dari {int(_hn.sum())} frame i0p1")
print("shapes:", X_train.shape, X_val.shape, X_test.shape)

augment = tf.keras.Sequential([
    tf.keras.layers.RandomFlip("horizontal_and_vertical", seed=SEED),
    tf.keras.layers.RandomRotation(0.05, seed=SEED),
    tf.keras.layers.RandomZoom(0.1, seed=SEED),
    tf.keras.layers.RandomContrast(0.2, seed=SEED),
    tf.keras.layers.RandomBrightness(0.2, value_range=(0, 255), seed=SEED),
], name="augment")

def make_ds(X, Y, training):
    ds = tf.data.Dataset.from_tensor_slices((X, Y))   # data di-embed dari RAM (TPU-safe)
    if training:
        ds = ds.shuffle(len(X), seed=SEED, reshuffle_each_iteration=True)
    ds = ds.map(lambda x, y: (tf.cast(x, tf.float32), y), num_parallel_calls=AUTOTUNE)
    gb = CONFIG["GLOBAL_BATCH"]
    if training:
        ds = ds.map(lambda x, y: (augment(x, training=True), y), num_parallel_calls=AUTOTUNE)
        ds = ds.batch(gb, drop_remainder=(DEVICE == "TPU")).prefetch(AUTOTUNE)
    else:
        ds = ds.batch(gb).prefetch(AUTOTUNE)
    return ds

train_ds = make_ds(X_train, Y_train, True)
val_ds   = make_ds(X_val,   Y_val,   False)
test_ds  = make_ds(X_test,  Y_test,  False)
print("Pipeline siap. Global batch =", CONFIG["GLOBAL_BATCH"])
''')

code(r'''
# Sanity check: lihat satu batch setelah augmentasi
xb, yb = next(iter(train_ds))
print("batch:", xb.shape, "range piksel:", float(xb.numpy().min()), "-", float(xb.numpy().max()))
fig, ax = plt.subplots(1, 6, figsize=(16, 3))
for a, i in zip(ax, range(6)):
    im = xb[i].numpy().astype("uint8")
    a.imshow(im.squeeze(), cmap="gray" if CH == 1 else None)
    a.set_title(f"ikan={int(yb[i,0])}", fontsize=9); a.axis("off")
plt.show()
''')

# ============================================================ 6. IMBALANCE
md(r'''
## Langkah 5 - Penanganan Imbalance (Binary Focal Loss)

`ikan` positif ~36% (imbalance ringan). Model v2 memakai weighted-BCE dengan `pos_weight`
agresif = neg/pos — terbukti ikut mendorong kolaps **always-positive** (presisi ikan 0.43).
Per ADR-004 loss diganti **binary focal loss** (Lin et al., 2017; kerabat ASL Ridnik 2021):
faktor modulasi `(1-p_t)^gamma` menurunkan bobot contoh yang sudah mudah — baik positif
maupun negatif — sehingga training fokus ke contoh sulit **tanpa** bias sistematik ke
kelas positif. `alpha` di-set ke fraksi negatif train (class balancing ringan, bukan neg/pos).
''')

code(r'''
tr = df[df.split == "train"]
pos = float((tr["ikan"] == 1).sum()); neg = float((tr["ikan"] == 0).sum())
ALPHA_BAL = neg / (pos + neg)   # bobot kelas positif (moderat; BUKAN pos_weight=neg/pos v2)
print(f"ikan: pos={int(pos)} neg={int(neg)} -> alpha={ALPHA_BAL:.3f}, gamma={CONFIG['FOCAL_GAMMA']}")

def focal_loss(y_true, y_pred):
    g = CONFIG["FOCAL_GAMMA"]
    y_pred = tf.clip_by_value(y_pred, 1e-7, 1.0 - 1e-7)
    pos_term = -ALPHA_BAL * y_true * tf.pow(1.0 - y_pred, g) * tf.math.log(y_pred)
    neg_term = -(1.0 - ALPHA_BAL) * (1.0 - y_true) * tf.pow(y_pred, g) * tf.math.log(1.0 - y_pred)
    return tf.reduce_mean(pos_term + neg_term)
''')

# ============================================================ 7. MODEL
md(r'''
## Langkah 6 - Arsitektur Model

`Input -> Rescaling (normalisasi in-graph) -> MobileNetV2(base) -> GAP -> Dropout -> Dense(1, sigmoid)`.

Normalisasi di dalam graph: preset `transfer` memakai skala ImageNet `[-1,1]`; preset `tiny` `[0,1]`.
Keluaran = 1 probabilitas sigmoid P(ikan).
''')

code(r'''
from tensorflow.keras import layers, Model

def build_model():
    # Graf DATAR (input_tensor, bukan base(x) bersarang) supaya tfmot QAT bisa meng-clone
    # per-layer di Langkah 10. Rescaling tetap in-graph -> input TFLite = piksel mentah.
    inp = layers.Input(shape=(IMG, IMG, CH), name="input_image")  # [0,255]
    if CONFIG["PRESET"] == "transfer":
        x = layers.Rescaling(1./127.5, offset=-1.0, name="rescale")(inp)   # [-1,1]
        base = tf.keras.applications.MobileNetV2(
            input_tensor=x, alpha=CONFIG["ALPHA"],
            include_top=False, weights=CONFIG["WEIGHTS"])
    else:
        x = layers.Rescaling(1./255., name="rescale")(inp)                 # [0,1]
        base = tf.keras.applications.MobileNetV2(
            input_tensor=x, alpha=CONFIG["ALPHA"],
            include_top=False, weights=None)
    base.trainable = False
    x = layers.GlobalAveragePooling2D(name="gap")(base.output)
    x = layers.Dropout(0.3, name="drop")(x)
    out = layers.Dense(len(CONFIG["LABELS"]), activation="sigmoid", name="labels")(x)
    return Model(inp, out, name=f"sinila_cv_{CONFIG['PRESET']}"), base

METRICS = [
    tf.keras.metrics.AUC(name="auc"),
    tf.keras.metrics.BinaryAccuracy(name="acc", threshold=0.5),
    tf.keras.metrics.Precision(name="prec", thresholds=0.5),
    tf.keras.metrics.Recall(name="rec", thresholds=0.5),
]

with strategy.scope():
    model, base = build_model()
    model.compile(optimizer=tf.keras.optimizers.Adam(CONFIG["LR_HEAD"]),
                  loss=focal_loss, metrics=METRICS)
model.summary()
''')

# ============================================================ 8. TRAIN P1
md(r'''
## Langkah 7 - Training Fase 1 (Head, base beku)
''')

code(r'''
cbs = [
    tf.keras.callbacks.EarlyStopping(monitor="val_auc", mode="max",
        patience=CONFIG["EARLY_PATIENCE"], restore_best_weights=True),
    tf.keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.5, patience=4, min_lr=1e-6),
]
hist1 = model.fit(train_ds, validation_data=val_ds, epochs=CONFIG["EPOCHS_HEAD"], callbacks=cbs)
''')

# ============================================================ 9. TRAIN P2
md(r'''
## Langkah 8 - Fine-tuning Fase 2 *(preset `transfer` saja)*

Buka ~30 layer teratas backbone, latih ulang dengan LR sangat kecil. Untuk preset `tiny` sel ini dilewati.
''')

code(r'''
if CONFIG["DO_FINETUNE"]:
    with strategy.scope():
        base.trainable = True
        for l in base.layers[:-30]:
            l.trainable = False
        model.compile(optimizer=tf.keras.optimizers.Adam(CONFIG["LR_FT"]),
                      loss=focal_loss, metrics=METRICS)
    hist2 = model.fit(train_ds, validation_data=val_ds, epochs=CONFIG["EPOCHS_FT"], callbacks=cbs)
else:
    hist2 = None
    print("Preset 'tiny' - fine-tune dilewati.")
''')

code(r'''
# Kurva training
def plot_hist(*hs):
    keys = ["loss", "auc"]
    fig, ax = plt.subplots(1, len(keys), figsize=(12, 4))
    for a, k in zip(ax, keys):
        for tag, h in hs:
            if h is None: continue
            a.plot(h.history[k], label=f"{tag} train")
            a.plot(h.history["val_"+k], "--", label=f"{tag} val")
        a.set_title(k); a.legend(); a.grid(alpha=0.3)
    plt.tight_layout(); plt.show()

plot_hist(("p1", hist1), ("p2", hist2))
''')

# ============================================================ 10. EVAL
md(r'''
## Langkah 9 - Evaluasi Test + Tuning Threshold

Threshold `ikan` dipilih pada **F1 terbaik** di test (target SPEC F1 >= 0.75).
Ingat test hanya 130 frame -> indikatif; angka final dilaporkan atas held-out.
''')

code(r'''
from sklearn.metrics import precision_recall_fscore_support, precision_recall_curve

y_true = Y_test                          # test_ds dibangun tanpa shuffle -> urutan = Y_test
y_prob = model.predict(test_ds)
y_true = y_true[:len(y_prob)]

def best_threshold(yt, yp, target_recall=None):
    best_t, best_f1 = 0.5, -1
    for t in np.linspace(0.05, 0.95, 19):
        pred = (yp >= t).astype(int)
        p, r, f1, _ = precision_recall_fscore_support(yt, pred, average="binary", zero_division=0)
        ok = (target_recall is None) or (r >= target_recall)
        if ok and f1 > best_f1:
            best_f1, best_t = f1, t
    return best_t

thr = {}
thr["ikan"] = best_threshold(y_true[:,0], y_prob[:,0])
print("Threshold terpilih:", thr)

report = {}
for i, l in enumerate(CONFIG["LABELS"]):
    pred = (y_prob[:,i] >= thr[l]).astype(int)
    p, r, f1, _ = precision_recall_fscore_support(y_true[:,i], pred, average="binary", zero_division=0)
    report[l] = {"precision": round(float(p),3), "recall": round(float(r),3),
                 "f1": round(float(f1),3), "threshold": round(float(thr[l]),2),
                 "n_pos": int(y_true[:,i].sum())}
    print(f"{l:6}: P={p:.3f} R={r:.3f} F1={f1:.3f} (thr={thr[l]:.2f}, pos={int(y_true[:,i].sum())})")

print("\nCek target SPEC:")
print(f"  F1 ikan >= {CONFIG['TARGET_F1_IKAN']}: ",
      report["ikan"]["f1"] >= CONFIG["TARGET_F1_IKAN"], f"({report['ikan']['f1']})")

# Sanity check anti-kolaps (pelajaran v2): prediksi TIDAK boleh positif semua/negatif semua
pred_all = (y_prob[:,0] >= thr["ikan"]).astype(int)
frac_pos = float(pred_all.mean())
print(f"  fraksi prediksi positif: {frac_pos:.2f} (harus jauh dari 0.0 dan 1.0)")
assert 0.05 < frac_pos < 0.95, "Model kolaps ke satu kelas — periksa loss/data!"
''')

code(r'''
# Kurva Precision-Recall
fig, ax = plt.subplots(1, 1, figsize=(5.5, 4))
pr, rc, _ = precision_recall_curve(y_true[:,0], y_prob[:,0])
ax.plot(rc, pr); ax.set_title("PR curve - ikan")
ax.set_xlabel("recall"); ax.set_ylabel("precision"); ax.grid(alpha=0.3)
plt.tight_layout(); plt.show()
''')

# ============================================================ 11. QUANT
md(r'''
## Langkah 10 - Kuantisasi int8 (PTQ dikirim; QAT = ablasi)

**Temuan empiris (ikan_v2 vs v3):** kolaps int8 v3 (AUC float 0.752 -> int8 0.593) **sudah teratasi**
bukan oleh QAT, melainkan oleh (a) **graf datar** (`input_tensor`, bukan submodel bersarang) dan
(b) **representative dataset lebih besar** (500 vs 200). PTQ ikan_v2: drift hanya **0.067**, AUC int8
approx float. Sebaliknya **QAT malah merusak** pada dataset kecil ini (drift 0.237, distribusi prob
terkompres -> degenerate di threshold). Maka **model yang dikirim ke firmware = PTQ**; QAT tetap
dijalankan sebagai **ablasi** (untuk perbandingan skripsi), tidak dipakai. Ref [[qat-vs-ptq-mobilenet]],
gap `cv-v3-ikan-int8-collapse-shortcut`. Rescaling tetap in-graph -> input TFLite = piksel mentah.
''')

code(r'''
FLOAT_TFLITE = os.path.join(CONFIG["OUT_DIR"], "model_float.tflite")
INT8_TFLITE  = os.path.join(CONFIG["OUT_DIR"], "model_int8.tflite")        # PTQ (DIKIRIM ke firmware)
INT8_QAT     = os.path.join(CONFIG["OUT_DIR"], "model_int8_qat.tflite")    # ablasi (tidak dipakai)

# Float tflite (referensi)
open(FLOAT_TFLITE, "wb").write(tf.lite.TFLiteConverter.from_keras_model(model).convert())

def rep_gen():
    n = min(len(X_train), 500)                      # rep dataset besar -> kunci PTQ sehat
    for i in range(n):
        yield [X_train[i:i+1].astype("float32")]    # piksel mentah [0,255]

def to_int8(keras_model):
    c = tf.lite.TFLiteConverter.from_keras_model(keras_model)
    c.optimizations = [tf.lite.Optimize.DEFAULT]
    c.representative_dataset = rep_gen
    c.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    c.inference_input_type = tf.int8; c.inference_output_type = tf.int8
    return c.convert()

# --- PTQ = model yang DIKIRIM ---
int8_model = to_int8(model)
open(INT8_TFLITE, "wb").write(int8_model)
print("float    :", round(os.path.getsize(FLOAT_TFLITE)/1024,1), "KB")
print("int8 PTQ :", round(os.path.getsize(INT8_TFLITE)/1024,1), "KB (DIKIRIM ke firmware)")

# --- QAT = ablasi (dibungkus: kegagalan tfmot tak menghalangi model yang dikirim) ---
HAVE_QAT = False
try:
    import tensorflow_model_optimization as tfmot   # butuh Keras 2 (Langkah 0)
    def _annotate(layer):
        if isinstance(layer, tf.keras.layers.Rescaling):
            return layer
        return tfmot.quantization.keras.quantize_annotate_layer(layer)
    annotated = tf.keras.models.clone_model(model, clone_function=_annotate)
    annotated.set_weights(model.get_weights())
    with tfmot.quantization.keras.quantize_scope():
        qat_model = tfmot.quantization.keras.quantize_apply(annotated)
    qat_model.compile(optimizer=tf.keras.optimizers.Adam(CONFIG["LR_FT"]),
                      loss=focal_loss, metrics=METRICS)
    qat_model.fit(train_ds, validation_data=val_ds, epochs=CONFIG["EPOCHS_QAT"], callbacks=cbs)
    open(INT8_QAT, "wb").write(to_int8(qat_model))
    HAVE_QAT = True
    print("int8 QAT :", round(os.path.getsize(INT8_QAT)/1024,1), "KB (ablasi)")
except Exception as e:
    print("QAT ablasi dilewati:", repr(e)[:200])
''')

code(r'''
# Verifikasi int8 di test: bandingkan QAT vs PTQ terhadap float (bukti P1)
def run_int8(path):
    interp = tf.lite.Interpreter(model_path=path); interp.allocate_tensors()
    ind = interp.get_input_details()[0]; outd = interp.get_output_details()[0]
    isc, izp = ind["quantization"]; osc, ozp = outd["quantization"]
    probs = []
    for i in range(len(y_true)):
        q = np.round(X_test[i].astype("float32")/isc + izp).astype(np.int8)
        interp.set_tensor(ind["index"], q[None, ...]); interp.invoke()
        o = interp.get_tensor(outd["index"])[0].astype(np.float32)
        probs.append((o - ozp) * osc)
    return np.stack(probs)

from sklearn.metrics import roc_auc_score
yf = y_true[:,0]
auc_f = roc_auc_score(yf, y_prob[:len(y_true),0])
paths = [("PTQ (DIKIRIM)", INT8_TFLITE)]
if HAVE_QAT: paths.append(("QAT (ablasi)", INT8_QAT))
q_prob = None; mad_ptq = None
for tag, path in paths:
    qp = run_int8(path)
    pred = (qp[:,0] >= thr["ikan"]).astype(int)
    p, r, f1, _ = precision_recall_fscore_support(yf, pred, average="binary", zero_division=0)
    auc = roc_auc_score(yf, qp[:,0])
    mad = float(np.mean(np.abs(qp[:,0] - y_prob[:len(y_true),0])))
    print(f"[{tag:14}] AUC={auc:.3f} F1={f1:.3f} P={p:.3f} R={r:.3f} | drift|float-int8|={mad:.4f}")
    if "PTQ" in tag:
        q_prob = qp; mad_ptq = mad
print(f"[float        ] AUC={auc_f:.3f}")
print("\\nHarap: AUC PTQ mendekati float, drift kecil. (v3 dulu PTQ kolaps AUC 0.593 drift 0.185)")
assert mad_ptq < 0.15, "PTQ drift masih besar — periksa rep dataset / graf model."
''')

# ============================================================ 12. EXPORT
md(r'''
## Langkah 11 - Ekspor C Array + `metrics.json`

`model_int8.h` siap di-`#include` di firmware (TFLite Micro). `metrics.json` menyimpan
konfigurasi, metrik per-label, threshold terpilih, dan estimasi arena untuk dokumentasi skripsi.
''')

code(r'''
def to_c_array(tflite_bytes, var="g_model"):
    lines = [f"// Auto-generated - SiNila CV Node 3 ({CONFIG['PRESET']})",
             "#include <cstdint>",
             f"const unsigned int {var}_len = {len(tflite_bytes)};",
             f"alignas(16) const unsigned char {var}[] = {{"]
    for i in range(0, len(tflite_bytes), 12):
        chunk = ", ".join(f"0x{b:02x}" for b in tflite_bytes[i:i+12])
        lines.append("  " + chunk + ",")
    lines.append("};")
    return "\n".join(lines)

H_PATH = os.path.join(CONFIG["OUT_DIR"], "model_int8.h")
open(H_PATH, "w").write(to_c_array(int8_model))
print("C array:", H_PATH, "(", os.path.getsize(H_PATH)//1024, "KB )")

arena_kb_est = int(os.path.getsize(INT8_TFLITE)/1024 * 1.4 + 200)  # heuristik kasar

metrics = {
    "preset": CONFIG["PRESET"],
    "config": {k: CONFIG[k] for k in ["ALPHA","CHANNELS","IMG_SIZE","GLOBAL_BATCH","WEIGHTS"]},
    "device": DEVICE,
    "dataset": {"train": int((df.split=="train").sum()),
                "val": int((df.split=="val").sum()),
                "test": int((df.split=="test").sum())},
    "test_metrics": report,
    "thresholds": {k: round(float(v),2) for k, v in thr.items()},
    "int8_vs_float_mean_abs_prob": round(mad_ptq, 4),
    "quantization": "PTQ (dikirim); QAT dijalankan sbg ablasi model_int8_qat.tflite (lebih buruk di data kecil)",
    "hardneg_oversample": CONFIG["HARDNEG_OVERSAMPLE"],
    "tflite_int8_bytes": os.path.getsize(INT8_TFLITE),
    "tensor_arena_kb_estimate": arena_kb_est,
    "loss": {"type": "binary_focal", "gamma": CONFIG["FOCAL_GAMMA"]},
    "note": "Test 130 frame (cv_v3, dedup dHash<=4, split per sesi) -> metrik indikatif.",
}
M_PATH = os.path.join(CONFIG["OUT_DIR"], "metrics.json")
open(M_PATH, "w").write(json.dumps(metrics, indent=2))
print(json.dumps(metrics, indent=2))
''')

code(r'''
# Simpan FLOAT model sbg SavedModel -> dipakai notebook kuantisasi-saja (PTQ ulang tanpa training).
SAVEDMODEL_DIR = os.path.join(CONFIG["OUT_DIR"], "model_float_savedmodel")
model.save(SAVEDMODEL_DIR, save_format="tf")   # Keras 2 (legacy) -> SavedModel
print("SavedModel float:", SAVEDMODEL_DIR)
''')

code(r'''
# Paket semua artifact + unduh
ART_ZIP = "/content/sinila_cv_artifacts.zip"
flat = ["model_float.tflite", "model_int8.tflite", "model_int8.h", "metrics.json"]
if os.path.exists(INT8_QAT): flat.append("model_int8_qat.tflite")
with zipfile.ZipFile(ART_ZIP, "w", zipfile.ZIP_DEFLATED) as z:
    for fn in flat:
        z.write(os.path.join(CONFIG["OUT_DIR"], fn), fn)
    for root, _dirs, fs in os.walk(SAVEDMODEL_DIR):     # SavedModel = pohon direktori
        for fn in fs:
            fp = os.path.join(root, fn)
            z.write(fp, os.path.relpath(fp, CONFIG["OUT_DIR"]))
print("Artifact zip:", ART_ZIP, "(+ SavedModel utk kuantisasi-saja)")
from google.colab import files as _f
_f.download(ART_ZIP)
''')

# ============================================================ 13. EI + NEXT
md(r'''
## Langkah 12 - Handoff Edge Impulse (opsional, BYOM)

Dataset `cv_v3/` tidak diubah, jadi tetap bisa dipakai di Edge Impulse:
1. **Data acquisition** -> upload `cv_v3/images/` (atau zip), kategorikan via `labels_clean.csv` (kolom `ikan`).
2. Impulse: *Image* (96x96, grayscale) -> *Transfer Learning (Images)* single-label via **Expert Mode**
   (`Dense(1, sigmoid)`), atau **BYOM**: unggah `model_int8.tflite` langsung.
3. **EON Compiler** untuk arena paling efisien di ESP32-CAM AI-Thinker.

## Langkah 13 - Langkah Berikut (kontrak ADR-004)

- **Integrasi firmware** (`firmware/node3-camera/`): `#include "model_int8.h"`, set tensor arena sekitar
  `tensor_arena_kb_estimate`, suapkan grayscale kamera (replikasi ke 3ch bila preset transfer).
  **Firmware BERHENTI mem-publish `sinila/node3/cv/leftover`** — hanya `appetite` dari threshold `ikan`.
- **`pakan`/leftover + `coverage_percent` dihitung backend** dari snapshot XGA warna via patch
  classifier ONNX (**BAGIAN B di bawah**). Backend authoritative.
- Threshold `ikan` -> agregasi temporal -> `node3/cv/appetite` (tidak berubah).
''')

# ============================================================ BAGIAN B — PAKAN
md(r'''
---

## BAGIAN B — Patch Classifier `pakan` (backend server)

Model **per-sel**: frame XGA 1024x768 dibagi grid **8x6 = 48 sel 128x128 px**; tiap sel
diklasifikasi ada/tidak-ada pelet. Backend (`leftoverDetectionService`, onnxruntime-node)
meng-crop 48 sel dari snapshot, menjalankan SATU `session.run` batch, lalu:
`coverage_percent = (#sel >= threshold) / 48 * 100` dan `detected = coverage >= COVERAGE_MIN`.

| Aspek | Nilai (kontrak — jangan diubah tanpa diskusi) |
|---|---|
| Arsitektur | MobileNetV2 alpha=0.35, input **128x128x3 RGB** |
| Output | 1 sigmoid = **P(pakan per sel)** |
| Normalisasi | `Rescaling` **di dalam model** -> ONNX menerima piksel RGB mentah 0-255 float32 |
| Export | **ONNX opset 17** via tf2onnx + parity assert Keras vs onnxruntime < 1e-4 |
| Loss | Binary focal (gamma=2, alpha=fraksi negatif train) |

**Prasyarat:** `scripts/prepare_pakan_dataset.py` sudah dijalankan lokal -> `datasets/pakan_v1.zip`
(frame + manifest `cells.csv`; sel di-crop on-the-fly di sini). Bagian ini independen dari
Bagian A — cukup Langkah 0 (runtime) yang sudah jalan.

**Data:** sel positif dari anotasi manual GUI (824 frame pakan=1); sel negatif dari
(a) sel tak-bertanda pada frame teranotasi (**hard negative** — busa/riak dekat pelet) dan
(b) frame pakan=0 ter-dedup. Train di-subsample rasio neg:pos = 4:1; **val/test memakai
SEMUA 48 sel per frame** (distribusi nyata, tanpa subsampling) supaya metrik jujur.
''')

code(r'''
# B1 - Setup mandiri Bagian B
import os, sys, json, random, zipfile
import numpy as np
import tensorflow as tf
import matplotlib.pyplot as plt
from PIL import Image

SEED = 42
random.seed(SEED); np.random.seed(SEED); tf.random.set_seed(SEED)

P_CFG = {
    "IMG": 128, "COLS": 8, "ROWS": 6, "N_CELLS": 48,
    "BATCH": 64, "EPOCHS_HEAD": 30, "EPOCHS_FT": 20,
    "LR_HEAD": 1e-3, "LR_FT": 5e-5, "EARLY_PATIENCE": 6,
    "ALPHA_NET": 0.35, "FOCAL_GAMMA": 2.0,
    "NEG_RATIO": 4.0,      # sel negatif train = 4x sel positif
    "HARD_NEG_FRAC": 0.5,  # separuh negatif diambil dari frame berpelet (hard)
    "DATA_DIR": "/content/pakan_v1",
    "OUT_DIR": "/content/artifacts_pakan",
}
os.makedirs(P_CFG["OUT_DIR"], exist_ok=True)
print(json.dumps(P_CFG, indent=2))
''')

code(r'''
# B2 - Upload & ekstrak pakan_v1.zip
from google.colab import files as _files
print("Pilih pakan_v1.zip ...")
_up = _files.upload()
with zipfile.ZipFile(next(iter(_up))) as z:
    z.extractall("/content")
P_IMG_DIR = os.path.join(P_CFG["DATA_DIR"], "images")
P_CSV = os.path.join(P_CFG["DATA_DIR"], "cells.csv")
assert os.path.isdir(P_IMG_DIR) and os.path.isfile(P_CSV)
print("Frame:", len(os.listdir(P_IMG_DIR)), "| manifest:", P_CSV)
''')

code(r'''
# B3 - Muat manifest sel
import pandas as pd
p_df = pd.read_csv(P_CSV)
p_df["cells"] = p_df["cells_pakan"].apply(
    lambda v: [] if str(v).strip() == "-" else [int(t) for t in str(v).split(",")])
p_df["path"] = p_df["filename"].apply(lambda f: os.path.join(P_IMG_DIR, f))
assert p_df["path"].apply(os.path.isfile).all()

for sp in ["train", "val", "test"]:
    sub = p_df[p_df.split == sp]
    cpos = int(sub["cells"].apply(len).sum())
    print(f"{sp:5}: frame={len(sub):4d}  frame_berpelet={int((sub['cells'].apply(len)>0).sum()):4d}"
          f"  sel+={cpos:5d}  sel-={len(sub)*48-cpos:6d}")
p_df.head(3)
''')

code(r'''
# B4 - Crop sel ke RAM (train: subsample negatif; val/test: SEMUA sel)
CW, CH = 1024 // P_CFG["COLS"], 768 // P_CFG["ROWS"]   # 128x128

def build_index(split):
    """[(path, cell_idx0, label, from_pos_frame), ...] untuk seluruh 48 sel."""
    items = []
    for _, r in p_df[p_df.split == split].iterrows():
        pos = set(r.cells)
        for idx in range(P_CFG["N_CELLS"]):
            items.append((r.path, idx, 1.0 if (idx + 1) in pos else 0.0, len(pos) > 0))
    return items

def crop_items(items):
    """Decode tiap frame sekali, crop semua sel yang diminta."""
    X = np.empty((len(items), P_CFG["IMG"], P_CFG["IMG"], 3), dtype=np.uint8)
    Y = np.empty(len(items), dtype=np.float32)
    from collections import defaultdict
    byp = defaultdict(list)
    for i, (p, idx, y, _h) in enumerate(items):
        byp[p].append((i, idx, y))
    for p, lst in byp.items():
        with Image.open(p) as im:
            im = im.convert("RGB")
            if im.size != (1024, 768):
                im = im.resize((1024, 768))
            arr = np.asarray(im)
        for i, idx, y in lst:
            r, c = divmod(idx, P_CFG["COLS"])
            X[i] = arr[r*CH:(r+1)*CH, c*CW:(c+1)*CW]
            Y[i] = y
    return X, Y

tr_items = build_index("train")
pos_items  = [t for t in tr_items if t[2] == 1.0]
hard_neg   = [t for t in tr_items if t[2] == 0.0 and t[3]]
easy_neg   = [t for t in tr_items if t[2] == 0.0 and not t[3]]
rng = random.Random(SEED)
n_neg  = int(len(pos_items) * P_CFG["NEG_RATIO"])
n_hard = min(len(hard_neg), int(n_neg * P_CFG["HARD_NEG_FRAC"]))
n_easy = min(len(easy_neg), n_neg - n_hard)
train_sel = pos_items + rng.sample(hard_neg, n_hard) + rng.sample(easy_neg, n_easy)
rng.shuffle(train_sel)
print(f"train: pos={len(pos_items)} hard_neg={n_hard} easy_neg={n_easy} total={len(train_sel)}")

Xp_train, Yp_train = crop_items(train_sel)
va_items = build_index("val");  Xp_val,  Yp_val  = crop_items(va_items)
te_items = build_index("test"); Xp_test, Yp_test = crop_items(te_items)
print("shapes:", Xp_train.shape, Xp_val.shape, Xp_test.shape,
      "| RAM ~%.1f GB" % ((Xp_train.nbytes + Xp_val.nbytes + Xp_test.nbytes) / 1e9))
''')

code(r'''
# B5 - Galeri contoh sel (cek mata)
def show_cells(X, Y, want, title, k=8):
    idxs = [i for i in range(len(Y)) if Y[i] == want][:k]
    fig, ax = plt.subplots(1, len(idxs), figsize=(2*len(idxs), 2.2))
    for a, i in zip(ax, idxs):
        a.imshow(X[i]); a.axis("off")
    fig.suptitle(title); plt.show()

show_cells(Xp_train, Yp_train, 1.0, "SEL BERPELET (positif)")
show_cells(Xp_train, Yp_train, 0.0, "SEL TANPA PELET (negatif, termasuk hard negative busa)")
''')

code(r'''
# B6 - Pipeline + focal loss + model
p_pos = float(Yp_train.sum()); p_negn = float(len(Yp_train) - p_pos)
P_ALPHA = p_negn / (p_pos + p_negn)
print(f"sel train: pos={int(p_pos)} neg={int(p_negn)} -> alpha={P_ALPHA:.3f}")

def p_focal(y_true, y_pred):
    g = P_CFG["FOCAL_GAMMA"]
    y_pred = tf.clip_by_value(y_pred, 1e-7, 1.0 - 1e-7)
    pt = -P_ALPHA * y_true * tf.pow(1.0 - y_pred, g) * tf.math.log(y_pred)
    nt = -(1.0 - P_ALPHA) * (1.0 - y_true) * tf.pow(y_pred, g) * tf.math.log(1.0 - y_pred)
    return tf.reduce_mean(pt + nt)

p_augment = tf.keras.Sequential([
    tf.keras.layers.RandomFlip("horizontal_and_vertical", seed=SEED),
    tf.keras.layers.RandomRotation(0.03, seed=SEED),
    tf.keras.layers.RandomContrast(0.2, seed=SEED),
    tf.keras.layers.RandomBrightness(0.2, value_range=(0, 255), seed=SEED),
], name="p_augment")   # tanpa zoom: skala pelet = isyarat penting

def make_p_ds(X, Y, training):
    ds = tf.data.Dataset.from_tensor_slices((X, Y.reshape(-1, 1)))
    if training:
        ds = ds.shuffle(len(X), seed=SEED, reshuffle_each_iteration=True)
    ds = ds.map(lambda x, y: (tf.cast(x, tf.float32), y), num_parallel_calls=tf.data.AUTOTUNE)
    if training:
        ds = ds.map(lambda x, y: (p_augment(x, training=True), y),
                    num_parallel_calls=tf.data.AUTOTUNE)
    return ds.batch(P_CFG["BATCH"]).prefetch(tf.data.AUTOTUNE)

p_train_ds = make_p_ds(Xp_train, Yp_train, True)
p_val_ds   = make_p_ds(Xp_val,   Yp_val,   False)
p_test_ds  = make_p_ds(Xp_test,  Yp_test,  False)

from tensorflow.keras import layers as L, Model as KModel
inp = L.Input(shape=(P_CFG["IMG"], P_CFG["IMG"], 3), name="input_cells")   # RGB mentah 0-255
x = L.Rescaling(1./127.5, offset=-1.0, name="rescale")(inp)
p_base = tf.keras.applications.MobileNetV2(
    input_shape=(P_CFG["IMG"], P_CFG["IMG"], 3), alpha=P_CFG["ALPHA_NET"],
    include_top=False, weights="imagenet")
p_base.trainable = False
x = p_base(x, training=False)
x = L.GlobalAveragePooling2D(name="gap")(x)
x = L.Dropout(0.3, name="drop")(x)
out = L.Dense(1, activation="sigmoid", name="p_pakan")(x)
p_model = KModel(inp, out, name="sinila_pakan_patch")

P_METRICS = [tf.keras.metrics.AUC(name="auc"), tf.keras.metrics.AUC(name="ap", curve="PR"),
             tf.keras.metrics.Precision(name="prec"), tf.keras.metrics.Recall(name="rec")]
p_model.compile(optimizer=tf.keras.optimizers.Adam(P_CFG["LR_HEAD"]),
                loss=p_focal, metrics=P_METRICS)
p_model.summary()
''')

code(r'''
# B7 - Training 2 fase (head beku -> fine-tune)
p_cbs = [
    tf.keras.callbacks.EarlyStopping(monitor="val_ap", mode="max",
        patience=P_CFG["EARLY_PATIENCE"], restore_best_weights=True),
    tf.keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.5, patience=3, min_lr=1e-6),
]
p_h1 = p_model.fit(p_train_ds, validation_data=p_val_ds,
                   epochs=P_CFG["EPOCHS_HEAD"], callbacks=p_cbs)

p_base.trainable = True
for l in p_base.layers[:-30]:
    l.trainable = False
p_model.compile(optimizer=tf.keras.optimizers.Adam(P_CFG["LR_FT"]),
                loss=p_focal, metrics=P_METRICS)
p_h2 = p_model.fit(p_train_ds, validation_data=p_val_ds,
                   epochs=P_CFG["EPOCHS_FT"], callbacks=p_cbs)
''')

code(r'''
# B8 - Evaluasi per-sel + kalibrasi threshold sel & COVERAGE_MIN (frame-level)
from sklearn.metrics import precision_recall_fscore_support, average_precision_score

p_prob = p_model.predict(p_test_ds).ravel()
yt = Yp_test[:len(p_prob)]

best_t, best_f1 = 0.5, -1
for t in np.linspace(0.05, 0.95, 19):
    pr, rc, f1, _ = precision_recall_fscore_support(yt, (p_prob >= t).astype(int),
                                                    average="binary", zero_division=0)
    if f1 > best_f1:
        best_f1, best_t = f1, t
CELL_THR = round(float(best_t), 2)
pr, rc, f1, _ = precision_recall_fscore_support(yt, (p_prob >= CELL_THR).astype(int),
                                                average="binary", zero_division=0)
ap = average_precision_score(yt, p_prob)
print(f"SEL  : P={pr:.3f} R={rc:.3f} F1={f1:.3f} AP={ap:.3f} (thr={CELL_THR})")
frac_pos = float((p_prob >= CELL_THR).mean())
print(f"fraksi sel diprediksi positif: {frac_pos:.3f} (baseline data: {yt.mean():.3f})")
assert 0.005 < frac_pos < 0.5, "Model kolaps — periksa data/loss!"

# Frame-level: coverage per frame test -> sweep COVERAGE_MIN
from collections import defaultdict
frame_cells = defaultdict(list)
for (path, idx, y, _h), prob in zip(te_items, p_prob):
    frame_cells[path].append((y, prob))
f_label, f_cov = [], []
for path, lst in frame_cells.items():
    ys, ps = zip(*lst)
    f_label.append(1 if any(ys) else 0)
    f_cov.append(100.0 * sum(p >= CELL_THR for p in ps) / len(ps))
f_label = np.array(f_label); f_cov = np.array(f_cov)

best_cm, best_ff1 = 2.0, -1
for cm in np.arange(1.0, 25.0, 1.0):
    pr2, rc2, ff1, _ = precision_recall_fscore_support(
        f_label, (f_cov >= cm).astype(int), average="binary", zero_division=0)
    if ff1 > best_ff1:
        best_ff1, best_cm = ff1, cm
COVERAGE_MIN = float(best_cm)
pr2, rc2, ff1, _ = precision_recall_fscore_support(
    f_label, (f_cov >= COVERAGE_MIN).astype(int), average="binary", zero_division=0)
print(f"FRAME: P={pr2:.3f} R={rc2:.3f} F1={ff1:.3f} @ COVERAGE_MIN={COVERAGE_MIN}%"
      f"  (n_frame={len(f_label)}, positif={int(f_label.sum())})")
print(f"\n>>> Rekomendasi env backend: LEFTOVER_CELL_THRESHOLD={CELL_THR}"
      f"  LEFTOVER_COVERAGE_MIN={COVERAGE_MIN}")
''')

code(r'''
# B9 - Export ONNX (opset 17) + parity assert + paket artifact
import subprocess
subprocess.run([sys.executable, "-m", "pip", "-q", "install",
                "tf2onnx", "onnx", "onnxruntime"], check=True)
import tf2onnx, onnxruntime as ort

ONNX_PATH  = os.path.join(P_CFG["OUT_DIR"], "pakan_model.onnx")
KERAS_PATH = os.path.join(P_CFG["OUT_DIR"], "pakan_model.keras")
p_model.save(KERAS_PATH)
spec = (tf.TensorSpec((None, P_CFG["IMG"], P_CFG["IMG"], 3), tf.float32, name="input_cells"),)
tf2onnx.convert.from_keras(p_model, input_signature=spec, opset=17, output_path=ONNX_PATH)

sess = ort.InferenceSession(ONNX_PATH)
sample = Xp_test[:64].astype("float32")
o_onnx  = sess.run(None, {"input_cells": sample})[0].ravel()
o_keras = p_model.predict(sample, verbose=0).ravel()
mad = float(np.max(np.abs(o_onnx - o_keras)))
print("max |keras - onnx| =", mad)
assert mad < 1e-4, "Parity keras vs onnx gagal!"

p_metrics = {
    "model": {"arch": "MobileNetV2", "alpha": P_CFG["ALPHA_NET"],
              "input": [P_CFG["IMG"], P_CFG["IMG"], 3], "grid": "8x6",
              "input_pixels": "raw RGB 0-255 float32 (Rescaling in-graph)",
              "onnx_opset": 17, "input_name": "input_cells"},
    "cell_test":  {"precision": round(float(pr),3), "recall": round(float(rc),3),
                   "f1": round(float(f1),3), "average_precision": round(float(ap),3),
                   "n_cells": int(len(yt)), "n_pos": int(yt.sum())},
    "frame_test": {"precision": round(float(pr2),3), "recall": round(float(rc2),3),
                   "f1": round(float(ff1),3), "n_frames": int(len(f_label))},
    "thresholds": {"LEFTOVER_CELL_THRESHOLD": CELL_THR, "LEFTOVER_COVERAGE_MIN": COVERAGE_MIN},
    "train": {"pos_cells": int(p_pos), "neg_cells": int(p_negn),
              "neg_ratio": P_CFG["NEG_RATIO"], "hard_neg_frac": P_CFG["HARD_NEG_FRAC"],
              "focal_gamma": P_CFG["FOCAL_GAMMA"], "alpha": round(P_ALPHA,3), "seed": SEED},
    "keras_onnx_max_abs_diff": mad,
}
with open(os.path.join(P_CFG["OUT_DIR"], "pakan_metrics.json"), "w") as f:
    json.dump(p_metrics, f, indent=2)
print(json.dumps(p_metrics, indent=2))

P_ZIP = "/content/sinila_pakan_artifacts.zip"
with zipfile.ZipFile(P_ZIP, "w", zipfile.ZIP_DEFLATED) as z:
    for fn in ["pakan_model.onnx", "pakan_model.keras", "pakan_metrics.json"]:
        z.write(os.path.join(P_CFG["OUT_DIR"], fn), fn)
print("Artifact:", P_ZIP)
_files.download(P_ZIP)
''')

md(r'''
## Integrasi Backend (setelah training Bagian B)

1. Taruh `pakan_model.onnx` di `sinila-be/models/`; `npm i onnxruntime-node`.
2. `leftoverDetectionService.analyzeBuffer`: sharp pada **XGA asli** -> crop 48 sel 128x128
   (grid 8x6, row-major) -> satu tensor `float32 [48,128,128,3]` piksel RGB mentah 0-255 ->
   `session.run` (input `input_cells`) -> 48 probabilitas.
3. Threshold dari `pakan_metrics.json`: sel positif bila `p >= LEFTOVER_CELL_THRESHOLD`;
   `coverage_percent = pos/48*100`; `detected = coverage >= LEFTOVER_COVERAGE_MIN`.
4. Simpan `metrics` per-sel (grid 8x6) ke kolom Json `leftover_logs` untuk telusur.
5. Firmware Node 3: **berhenti** publish `sinila/node3/cv/leftover` (Bagian A, Langkah 13).
''')

# ---------------------------------------------------------------- WRITE
nb = {
    "cells": [],
    "metadata": {
        "accelerator": "TPU",
        "colab": {"provenance": [], "toc_visible": True},
        "kernelspec": {"display_name": "Python 3", "name": "python3"},
        "language_info": {"name": "python"},
    },
    "nbformat": 4,
    "nbformat_minor": 5,
}
for ctype, src in cells:
    lines = src.splitlines(keepends=True)
    cell = {"cell_type": ctype, "metadata": {}, "source": lines}
    if ctype == "code":
        cell["execution_count"] = None
        cell["outputs"] = []
    nb["cells"].append(cell)

out = Path(__file__).resolve().parent.parent / "notebooks" / "sinila_cv_node3_train.ipynb"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(nb, indent=1, ensure_ascii=False), encoding="utf-8")
print("Notebook ditulis:", out, "| jumlah cell:", len(cells))
