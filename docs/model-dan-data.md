# Model, pelatihan, dataset, dan data pengujian

Jalur berkas pada dokumen ini relatif terhadap akar repositori. Ketentuan pemakaian ulang ada di [penggunaan-publik.md](penggunaan-publik.md).

## Model

| Berkas | Fungsi | Dijalankan di |
|---|---|---|
| `models/ikan/model_float_savedmodel/` | Model `ikan` sebelum kuantisasi, masukan *notebook* kuantisasi | Colab |
| `models/ikan/model_int8.tflite` | Klasifikasi ada/tidak ada ikan untuk skor nafsu makan (MobileNetV2, int8) | Node 3 (ESP32-CAM), tertanam sebagai `firmware/node3-camera/node3-camera/model_int8.h` |
| `models/pakan/pakan_model.onnx` | Deteksi sisa pakan per sel pada *grid* 8×6 | *Backend* |
| `models/clarity/clarity_model.onnx` | Klasifikasi kejernihan air (lingkup penelitian partner) | *Backend* |

Berkas `metrics.json` pada tiap folder memuat hasil evaluasi saat pelatihan.

## Pelatihan

| *Notebook* | Fungsi | Masukan | Keluaran |
|---|---|---|---|
| `notebooks/sinila_cv_node3_train.ipynb` | Melatih model `ikan` (Bagian A) dan `pakan` (Bagian B) | `datasets/cv_ikan_v2.zip`, `datasets/pakan_v1.zip` | `sinila_cv_artifacts.zip`, `sinila_pakan_artifacts.zip` |
| `notebooks/sinila_ikan_quantize.ipynb` | Kuantisasi int8 (PTQ) model `ikan` tanpa pelatihan ulang | `sinila_cv_artifacts.zip` dari *notebook* pertama, `datasets/cv_ikan_v2.zip` | `model_int8.tflite`, `model_int8.h`, `metrics.json` |
| `notebooks/sinila_clarity_train.ipynb` | Melatih model kejernihan air (partner) | `datasets/clarity_v1.zip` | `clarity_artifacts.zip` |

Semuanya dijalankan di Google Colab; dataset diunggah saat sel meminta. *Notebook* kuantisasi menerima arsip `.zip` apa pun yang memuat SavedModel, jadi tanpa melatih ulang cukup arsipkan `models/ikan/model_float_savedmodel/` lalu unggah. Sel keluaran dikosongkan, hasil evaluasinya ada di `metrics.json` pada `models/`. Jalur `sinila-be/models/` yang disebut di dalam *notebook* sama dengan `models/` di repositori ini.

*Notebook* `ikan`/`pakan` dan kuantisasi tidak ditulis tangan, melainkan dibangkitkan dari skrip generator; kutipan kode pada Bab 5.5.2 laporan merujuk nomor baris skrip tersebut.

| Skrip | Fungsi |
|---|---|
| `scripts/build_notebook.py`, `scripts/build_quantize_notebook.py` | Membangkitkan *notebook* `ikan`/`pakan` dan kuantisasi di `notebooks/` |
| `scripts/dedup_frames.py` | Deduplikasi *frame* yang hampir sama (dHash) |
| `scripts/prepare_dataset.py` | Membentuk *bundle* dataset `ikan` dan pembagian *train/val/test* |
| `scripts/prepare_pakan_cells.py`, `scripts/annotate_pakan_cells.py` | Membentuk dan menganotasi sel *grid* untuk model `pakan` |
| `scripts/prepare_pakan_dataset.py` | Membentuk *bundle* dataset `pakan` |
| `scripts/prepare_clarity_labels.py`, `scripts/prepare_clarity_dataset.py` | Menyiapkan label dan *bundle* dataset kejernihan air (partner) |
| `scripts/testing2.py` | Inferensi model kejernihan air pada folder citra (partner); dijalankan dari folder yang memuat `clarity_model.onnx` dan `imagetest/`, perlu `onnxruntime` dan `opencv-python` |

Skrip generator dapat langsung dijalankan (`python scripts/build_notebook.py`). Skrip penyiapan dataset disertakan sebagai dokumentasi proses: masukannya adalah *frame* mentah dan berkas label kerja yang tidak diterbitkan, sedangkan hasil akhirnya adalah arsip di `datasets/`.

## Dataset

| Berkas | Isi |
|---|---|
| `datasets/cv_ikan_v2.zip` | 1.145 *frame* + `labels_clean.csv` (label `ikan`, pembagian *train/val/test*) |
| `datasets/pakan_v1.zip` | 1.225 *frame* + `cells.csv` (sel berisi pakan pada *grid* 8×6) |
| `datasets/clarity_v1.zip` | 3.100 *frame* + `labels_clean.csv` (label `bersih`/`keruh` seimbang, pembagian *train/val/test* 2.170/465/465; lingkup penelitian partner) |


Arsip dataset disimpan lewat Git LFS; setelah `git clone`, jalankan `git lfs pull` untuk mengunduhnya.

## Data pengujian

Fixture pengujian untuk meninjau *dashboard* disimpan langsung pada `demo/seed-smart-water.ts` dan dimuat melalui `demo/run-seed.sh pengujian`. Seeder menyiapkan histori telemetri, sesi dan log pakan, hasil inferensi, metadata snapshot, serta catatan siklus. Mode `demo` hanya menyiapkan konfigurasi dan akun agar data baru dapat masuk dari perangkat yang aktif. Langkah penggunaan dan cakupan tiap mode dijelaskan di [presentasi.md](presentasi.md).

Berkas label yang tersedia di `laporan/pelabelan/` adalah `label_ikan.csv`, `label_sisa_pakan.csv`, dan `kunci.csv`; skrip pengolahnya ada di `laporan/hitung_label.py`. Fixture seeder dan label ini merupakan materi pengujian yang disertakan dalam repositori; isi seeder adalah data demonstrasi dan bukan rekaman langsung saat skrip dijalankan.

Angka hasil penelitian yang dikutip pada dokumentasi presentasi mengikuti laporan skripsi. Beberapa agregat dashboard dapat berbeda karena dashboard menghitung massa pakan dari kolom `feed_grams`, sedangkan perhitungan laporan menggunakan metode yang dijelaskan dalam laporan. Perbandingan tampilan dan angka tersebut tetap dirangkum di [presentasi.md](presentasi.md).
