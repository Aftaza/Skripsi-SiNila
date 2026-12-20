# Ketentuan penggunaan publik

Repositori ini diterbitkan supaya dapat diperiksa, dijalankan ulang, dan dikembangkan pihak lain. Dokumen ini merangkum apa yang boleh dilakukan, apa yang wajib dicantumkan, dan batasan isi repositori. Ringkasan ini tidak menggantikan teks lisensi; teks kanonis ada di `LICENSE` dan `LICENSE-CC-BY-4.0`, dengan salinan CC BY 4.0 di direktori aset data yang tercantum di bawah.

## Lisensi

| Bagian | Lisensi |
|---|---|
| Kode, konfigurasi, dokumentasi, dan berkas proyek lainnya, kecuali aset data pada baris berikutnya | Apache License 2.0 (`LICENSE` di akar repositori) |
| Dataset dan aset data/model: `datasets/`, `models/`, `demo/images/`, `laporan/pelabelan/` | Creative Commons Attribution 4.0 International (`LICENSE-CC-BY-4.0`); salinan lisensi tersedia di setiap direktori tersebut |

Pustaka pihak ketiga yang dipasang saat *build* (`package.json`, pustaka Arduino) dan bobot pralatih MobileNetV2 yang menjadi titik awal pelatihan model mengikuti lisensinya masing-masing. Lisensi proyek ini tidak menggantikan lisensi komponen pihak ketiga.

## Yang boleh dilakukan

- Memakai, menyalin, mengubah, dan menyebarkan kode maupun data, termasuk untuk tujuan komersial.
- Melatih ulang model, memakai dataset untuk penelitian lain, dan menerbitkan turunannya.

## Yang wajib dilakukan

| Bila Anda | Maka |
|---|---|
| Menyebarkan kode atau turunannya | Sertakan salinan `LICENSE`, pertahankan keterangan hak cipta, dan beri tanda pada berkas yang Anda ubah (Apache 2.0 pasal 4) |
| Memakai atau menyebarkan dataset, model, atau data pengujian | Cantumkan sumber, sertakan tautan ke lisensi CC BY 4.0, dan nyatakan bila ada perubahan |
| Menerbitkan karya ilmiah yang memakai isi repositori ini | Sitasi sesuai bagian berikut |

## Cara menyitasi

Rujukan resmi ada di `CITATION.cff` di akar repositori; GitHub menampilkannya lewat tombol *Cite this repository* dan dapat mengubahnya menjadi BibTeX. Metadata lisensinya menyatakan Apache 2.0 untuk perangkat lunak; dataset dan aset data memiliki lisensi CC BY 4.0 secara terpisah. Rujukan saat ini adalah skripsi para penulis; setelah artikel jurnalnya terbit, `CITATION.cff` akan menunjuk artikel tersebut dan itulah yang sebaiknya disitasi.

## Batasan isi yang perlu diketahui

- **Lingkup dua penelitian.** *Smart feeder* (Node 2, Node 3, model `ikan` dan `pakan`, data pemberian pakan) dan pengelolaan kualitas serta kejernihan air (Node 1, model `clarity`, `clarity_v1.zip`, data kualitas air) dikerjakan dua peneliti pada sistem yang sama. Pertanyaan atas suatu bagian ditujukan kepada peneliti bagian tersebut.
- **Data presentasi dan pengujian.** Mode `pengujian` memuat fixture yang telah disiapkan di repositori melalui seeder; sebagian telemetri tambahan dibangkitkan oleh skrip. Mode ini berguna untuk memeriksa tampilan dan alur dashboard, bukan sebagai data latih baru. Cakupan fixture dijelaskan di [presentasi.md](presentasi.md) dan [model-dan-data.md](model-dan-data.md).
- **Massa pakan bersifat nominal.** Sistem tidak memiliki sensor berat. Perhitungan hasil penelitian menggunakan metode dosis dan faktor massa yang dijelaskan dalam laporan; dashboard menghitung agregat berdasarkan `feed_grams`, sehingga beberapa angka dapat berbeda. Perbandingannya dirangkum di [presentasi.md](presentasi.md).
- **Cakupan model.** Kinerja model pada kolam, kamera, atau kondisi pencahayaan lain belum diuji.
- **Berkas kerja yang tidak disertakan.** Salinan penuh basis data dan berkas kerja yang tidak diperlukan untuk menjalankan aplikasi tidak menjadi bagian dari repositori. Fixture pengujian dan label yang tersedia dirangkum di [model-dan-data.md](model-dan-data.md).

## Keamanan dan kredensial

- Berkas `config.h` firmware di repo saat ini memuat kredensial WiFi dan alamat broker/backend untuk jaringan demo/proyek. Nilai tersebut tidak portabel; ganti `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_BROKER`, dan `BACKEND_HOST` Node 3 sebelum *flash* pada jaringan lain. Jangan gunakan kredensial demo untuk pemasangan yang dapat dijangkau dari internet.
- Rahasia backend (termasuk JWT dan kata sandi broker) diatur lewat `.env`, bukan nilai produksi yang aman untuk dibagikan. Konfigurasi Docker bawaan menghubungkan layanan pada mesin lokal; rincian alamat dan langkah setup ada di [menjalankan.md](menjalankan.md).
- Akun `admin@sinila.io` / `Sinila-1234` yang dibuat skrip presentasi hanya untuk pemakaian lokal. Jangan memakainya, atau kata sandi yang sama, pada pemasangan yang dapat dijangkau dari internet.
- `docker-compose.yml` ditujukan untuk satu mesin di jaringan lokal. Untuk pemasangan terbuka, ikuti [deploy-hardening.md](deploy-hardening.md).

## Tanpa jaminan

Kode dan data disediakan apa adanya, tanpa jaminan apa pun (Apache 2.0 pasal 7–8; CC BY 4.0 bagian 5). Sistem ini purwarupa penelitian: jangan mengandalkannya untuk menjaga ikan hidup tanpa pengawasan.
