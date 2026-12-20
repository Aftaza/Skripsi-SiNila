# Menyiapkan presentasi: dua mode `run-seed`

`run-seed` menyiapkan *stack* lokal dalam salah satu dari dua mode. **Keduanya menghapus seluruh isi basis data lokal dan foto di `backend/uploads/snapshots`** sebelum mengisinya ulang.

```bash
./demo/run-seed.sh pengujian                                              # Linux/macOS
./demo/run-seed.sh demo
powershell -ExecutionPolicy Bypass -File demo\run-seed.ps1 pengujian      # Windows
powershell -ExecutionPolicy Bypass -File demo\run-seed.ps1 demo
```

| Mode | Dipakai saat | Yang dimuat |
|---|---|---|
| `pengujian` | Tanpa alat; penguji meninjau hasil pengujian di *dashboard* | Seluruh data 27 Juli 07.00 – 2 Agustus 2026: 21 sesi pakan, log nafsu makan dan sisa pakan, 14 log kejernihan air, telemetri kualitas air, satu siklus kuras–isi (1 Agustus), 120 metadata snapshot dan 176 berkas gambar demo |
| `demo` | Alat terpasang dan menyala | Hanya konfigurasi (parameter beku Tabel 6.12 laporan, ambang dan kalibrasi Node 1, jadwal pakan 08.00/12.00/16.00, jadwal *burst* kejernihan 09.00/15.00) dan akun; histori kosong dan terisi langsung dari *node* |

Skrip menyalakan *stack* dan membuat `.env` dari `.env.example` bila belum ada. *Build* pertama memerlukan internet; setelah itu dapat dijalankan luring.

Buka http://localhost:3000 dan masuk dengan `admin@sinila.io` / `Sinila-1234`. Akun itu hanya untuk presentasi lokal; jangan dipakai pada pemasangan yang terbuka ke internet.

## Mode `pengujian`

Atur filter tanggal *dashboard* ke 27 Juli – 2 Agustus 2026. Sebelum 27 Juli 07.00 WIB, saat semua *node* mulai *online*, hanya konfigurasi (kalibrasi, ambang, jadwal, akun pada 25 Juli) yang tersimpan; tidak ada log. Pemberian pakan adaptif dan inferensi sisa pakan dimatikan pada pengaturan sistem karena tidak ada *node* yang menyala.

Mode ini memuat fixture yang sudah disiapkan dalam seeder; sebagian nilai tambahan dibangkitkan skrip untuk melengkapi tampilan. Ini bukan pengukuran langsung yang sedang berlangsung saat seeder dijalankan:

| Bagian | Keterangan |
|---|---|
| Sesi pakan, log dosis, nafsu makan, sisa pakan | Fixture yang dimuat dari `demo/seed-smart-water.ts`. |
| Snapshot | Fixture metadata snapshot dimuat oleh seeder; berkas gambar yang tersedia digunakan untuk tampilan galeri. |
| Telemetri kualitas air 27 Juli–2 Agustus | Fixture di seeder, dengan ketinggian air disesuaikan ke batas 40/10 cm; pada 1 Agustus 09.07–14.07 WIB data dilengkapi dengan siklus kuras–isi yang disusun untuk demo. |
| Siklus kuras–isi 1 Agustus, status *node*, log kejernihan | Dibangkitkan skrip penyusun *seeder* |
| Waktu kalibrasi, penimbangan, serta awal dan akhir siklus | Mengikuti waktu pelaksanaan pada laporan: kalibrasi 25 Juli 2026 pukul 15.00 WIB, penimbangan awal pukul 16.30 WIB, penimbangan akhir 3 Agustus 2026 sekitar pukul 12.00 WIB |

**Setelan seeder (kedua mode):** `pengujian` dan `demo` sama-sama menyimpan batas level air `40/10 cm`, NH3 `1.5 ppm`, turbidity `18500/20000`, serta timeout pengisian/pengurasan `3/4 jam`. Ini adalah override konfigurasi seeder, bukan nilai default firmware/skema backend. Default kode saat ini adalah level `59/50 cm`, NH3 `1.5 ppm`, turbidity `18500/20000`, dan timeout `1/0.5 jam`. Hanya mode `pengujian` yang mengisi histori telemetri air berskala `40/10 cm`; mode `demo` memulai dengan histori kosong.

### Angka *dashboard* dan angka laporan

Jumlah sesi, jumlah dosis, alasan berhenti, biomassa, dan *survival* (100 %) pada *dashboard* sama dengan Bab 6.1.7 laporan. Enam tampilan berikut berbeda karena *dashboard* dan laporan menghitungnya dengan cara yang berbeda dari data yang sama:

| Tampilan *dashboard* | Laporan | Sebab |
|---|---|---|
| Total pakan 955,08 g | 980,50 g (Tabel 6.13) | *Dashboard* menjumlahkan kolom `feed_grams` pada 52 baris log dosis. Laporan menghitung 53 dosis yang dikeluarkan × 18,5 g, termasuk satu dosis yang keluar tetapi konfirmasinya tidak tercatat (anomali A2) |
| Pakan harian 167,86 / 111,04 / 164,94 / 91,43 / 146,69 / 127,72 / 145,40 g | 166,50 / 111,00 / 166,50 / 92,50 / 166,50 / 129,50 / 148,00 g | Sebab yang sama; selisih terbesar pada hari ke-5, tempat anomali A2 terjadi |
| "Hemat 18,1 %" pada grafik pakan harian dan tabel perbandingan siklus | Selisih 31,43 % antarhari (Tabel 6.14) | *Dashboard* membandingkan seluruh pakan (955,08 g) dengan 21 sesi berdosis penuh (1.165,5 g), sehingga hari *baseline* ikut dihitung. Laporan membandingkan rata-rata per sesi hari adaptif (37,00 g) dengan hari *baseline* (53,96 g), dan menyatakan selisih itu belum dapat diatribusikan seluruhnya pada mekanisme adaptif (Tabel 6.16d) |
| FCR 4,78 | Rasio pakan : pertambahan biomassa ± 4,9, bukan FCR (Tabel 6.17) | Kartu FCR menghitung pakan tercatat ÷ pertambahan biomassa (955,08 ÷ 200). Laporan memakai pakan nominal (980,5 ÷ 200) dan tidak menyebutnya FCR karena pengujian hanya tujuh hari (Bab 2.2.2.1) |
| SGR 0,93 %/hari | 0,91 %/hari (Tabel 6.17) | *Dashboard* membagi dengan selang jam yang sebenarnya, 8,8 hari (25 Juli 16.30 – 3 Agustus 12.00 WIB); laporan membagi dengan selang hari kalender, 9 hari |
| Sebaran alasan berhenti: 13 batas atas, 5 *appetite*, 2 sisa pakan, 1 galat | 5 *appetite*, 2 sisa pakan, 2 batas atas (Tabel 6.16) | *Dashboard* menghitung seluruh 21 sesi; Tabel 6.16 hanya 9 sesi pada hari adaptif |

Angka yang menjadi hasil penelitian adalah angka laporan. Cara menghitungnya ulang ada di [model-dan-data.md](model-dan-data.md).

## Mode `demo`

Pemberian pakan adaptif, henti dini berbasis *computer vision*, dan inferensi sisa pakan menyala; sesi pakan berjalan pada jadwal atau dimulai dari *dashboard*.

Sebelum menyalakan alat, arahkan *firmware* ke laptop yang menjalankan *stack* (lihat [firmware.md](firmware.md)):

1. Atur `MQTT_BROKER` pada `config.h` tiap *node* ke alamat IP laptop yang menjalankan broker.
2. Atur `BACKEND_HOST` pada `config.h` Node 3 ke alamat IP laptop yang sama; Node 3 mengunggah snapshot melalui HTTP port 80. Nilai jaringan dalam konfigurasi repo adalah nilai demo/proyek dan mungkin perlu diganti.

`BACKEND_PUBLIC_URL` di `.env` cukup `http://localhost` selama *dashboard* dibuka di laptop itu sendiri. Bila dibuka dari perangkat lain, ikuti [menjalankan.md](menjalankan.md).

Tanpa alat, *node* tiruan dapat menggantikannya: `docker compose --profile sim up -d`.

## Menunjukkan waktu komputasi saat sistem berjalan

Waktu komputasi alat dan *backend* dapat dibaca dari log *backend*. `MODE_UJI` backend harus diaktifkan lewat `.env`; pada konfigurasi firmware yang ada di repositori, `MODE_UJI` saat ini sudah didefinisikan untuk Node 1, Node 2, dan Node 3. Untuk firmware penggunaan normal, komentari definisi tersebut sebelum *flash*.

1. **Backend.** Isi `MODE_UJI=true` di `.env`, lalu nyalakan ulang *stack*: `docker compose up -d`.
2. **Firmware** (hanya bila alat dipakai). Pastikan `#define MODE_UJI` aktif pada `config.h` tiap *node*, lalu *flash* ulang bila konfigurasi firmware sebelumnya berbeda (lihat [uji-meja-alat.md](uji-meja-alat.md)).
3. Buka log dan jalankan sistem seperti biasa (sesi pakan, *burst* kejernihan, kuras–isi):

```bash
docker compose logs -f backend | grep UJI
```

Contoh baris yang muncul:

```text
[UJI backend] clarity total=25.4 ms onnx=4.0 ms hasil=BERSIH idx=100.0
[UJI backend] sisa pakan total=368.7 ms onnx=132.5 ms (48 sel) hasil=TIDAK 0.0%
[UJI node3] {"node_id":"node3","aksi":"SNAPSHOT",...,"capture_ms":...,"upload_ms":...}
[UJI node3 serial] [UJI] APPETITE 180 frame | reinit=... ms | rata2 capture=... preprocess=... invoke=... ms | ...
[UJI node1 serial] [UJI] CUTOFF KURAS_TUTUP level=10.0 cm target=10.0 cm galat=0.0 cm T_cutoff=4 ms
```

| Awalan | Sumber | Isi |
|---|---|---|
| `[UJI backend]` | *Backend*, setiap foto yang dianalisis | `total` = satu foto utuh (*decode*, *preprocess* `sharp`, ONNX); `onnx` = inferensi model saja |
| `[UJI nodeN]` | *Firmware* `MODE_UJI`, topik `sinila/test/<node>/uji` | Ringkasan pewaktu dalam JSON (`*_ms` diukur `millis()` di perangkat) |
| `[UJI nodeN serial]` | *Firmware* `MODE_UJI`, topik `sinila/test/<node>/log` | Salinan Serial Monitor *node*, termasuk baris `[UJI] ...` |

Node 1 dan Node 3 mengirim salinan Serial; Node 2 hanya mengirim ringkasan JSON. Foto yang tertahan gerbang malam atau cipratan tidak menjalankan ONNX dan tidak memunculkan baris `[UJI backend]`.

**Tanpa alat** (mode `pengujian`), waktu komputasi *backend* dapat ditunjukkan dengan menjalankan ulang skrip inferensi pada fixture demonstrasi yang tersedia:

```bash
docker compose exec backend npx tsx firmware/pengujian/uji-inferensi.ts clarity
docker compose exec backend npx tsx firmware/pengujian/uji-inferensi.ts leftover
```

Tanpa argumen folder, skrip memakai lokasi fixture bawaan.

Skrip memanggil *service* inferensi *backend* apa adanya tanpa basis data, lalu mencetak ringkasan:

```text
Cold start (muat model + foto pertama): 337.4 ms
analyzeBuffer total : n=70 rata2=31.7 sd=10.9 min=16.1 maks=73.6 ms
session.run (ONNX)  : n=70 rata2=3.6 sd=2.0 min=1.9 maks=10.5 ms
CSV: firmware/pengujian/hasil/inferensi-clarity-….csv
```

Rincian per foto tersimpan sebagai CSV di `firmware/pengujian/hasil/` (folder ini di-mount ke kontainer *backend*). Contoh di atas berasal dari uji ulang 11 Desember 2026; pengujian partner mencatat total 25,4 ms dan ONNX 3,1 ms (`hasil/inferensi-clarity-2026-11-18T04-54-49-488Z.csv`). Angka berubah setiap kali dijalankan mengikuti beban CPU, terutama sesaat setelah *stack* baru menyala, jadi yang dibandingkan adalah besarannya. Bila `MODE_UJI=true`, skrip ini juga mencetak baris `[UJI backend]` per foto.

Setelah presentasi, kembalikan `MODE_UJI=false` di `.env` dan `// #define MODE_UJI` di *firmware*.
