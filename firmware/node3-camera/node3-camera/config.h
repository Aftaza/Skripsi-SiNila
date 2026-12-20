#pragma once

// Mode uji meja (Bab 6 laporan, docs/uji-meja-alat.md). Untuk firmware lapangan biarkan
// baris di bawah dikomentari. Hapus "//" untuk menyalakan pewaktu "[UJI] ..." dan
// publish ke sinila/test/node3/uji.
#define MODE_UJI

#define WIFI_SSID       "Sinila-Demo"
#define WIFI_PASSWORD   "Sinila-1234"

#define MQTT_BROKER     "192.168.8.100"
#define MQTT_PORT       1883
#define NODE_ID         "node3"

// MQTT topics -- must match src/services/mqttService.ts exactly
#define TOPIC_APPETITE       "sinila/node3/cv/appetite"
// sinila/node3/cv/leftover: TIDAK dipublish edge lagi -- backend jadi publisher (Phase 4A/ADR-004)
#define TOPIC_SNAPSHOT_DONE  "sinila/node3/snapshot/done"
#define TOPIC_STATUS         "sinila/node3/status"
#define TOPIC_SNAPSHOT_CMD   "sinila/node3/snapshot/command"
#define TOPIC_CV_CONTROL    "sinila/node3/cv/control"       // toggle IR LED + mode
#define TOPIC_DATASET_CMD   "sinila/node3/dataset/command"  // batch collection
#define TOPIC_DATASET_DONE  "sinila/node3/dataset/done"     // batch done notification
#define TOPIC_CV_COMMAND    "sinila/node3/cv/command"       // appetite burst trigger (Phase 4B)

// ---------------------------------------------------------------------------
// CV appetite inference (Phase 4B) -- knob kalibrasi lapangan, JANGAN hardcode
// Model: model_int8.h (v3, MobileNetV2 a=0.35, 96x96x3 int8, sigmoid P(ikan))
// ---------------------------------------------------------------------------
#define CV_PROB_THRESHOLD      0.30f   // tau P(ikan) per-frame (metrics.json v3: threshold ikan)
#define CV_FREQ_HIGH           0.60f   // freq >= ini -> TINGGI
#define CV_FREQ_MED            0.30f   // CV_FREQ_MED <= freq < CV_FREQ_HIGH -> SEDANG, di bawahnya RENDAH

// Jendela burst. Ikan naik ke permukaan secara sporadis selama 3-5 menit sesi
// makan; burst lama (5 frame @ jeda 1000 ms = 9,3 detik) hanya melihat ~3% dari
// jendela itu, jadi hasilnya lebih banyak ditentukan keberuntungan waktu daripada
// nafsu makan. Inferensi sendiri makan 1068 ms/frame = 0,94 fps, jadi jeda 0
// SUDAH memberi laju ~1 fps tanpa buffer apa pun: ESP32 mengonsumsi frame
// secepat ia menangkapnya, tidak ada antrean yang menumpuk.
//   180 frame x 1068 ms = 3,2 menit (64% jendela) -- default
//   280 frame x 1068 ms = 5,0 menit (100% jendela) -- lewat perintah MQTT
// KONSEKUENSI: arti `freq` berubah dari "ada ikan dalam 9 detik" jadi "bagian
// jendela makan dengan ikan di permukaan". Nilainya turun sistematis, jadi
// CV_FREQ_HIGH/CV_FREQ_MED di atas WAJIB dikalibrasi ulang lewat sweep Phase 7.
#define CV_DEFAULT_FRAMES      180     // N frame per burst bila tak diminta
#define CV_DEFAULT_INTERVAL_MS 0       // jeda antar frame; 0 = back-to-back 0,94 fps
#define CV_MAX_FRAMES          300     // clamp permintaan (~5,3 menit)
#define CV_TENSOR_ARENA_KB     400     // arena TFLM di PSRAM; tune dari log "arena used"

// Frame bukti: satu gambar per burst -- frame dengan P(ikan) TERTINGGI, yaitu
// momen model paling yakin ikan ada di permukaan. Dipakai untuk melabeli ground
// truth di tab Kalibrasi, dan sebagai bukti yang bisa diperiksa penguji.
//
// HATI-HATI, DUA JEBAKAN TERUKUR (bench 2026-07-29 di board):
// 1. Skala quality fmt2jpg/frame2jpg adalah jpge 1-100, makin BESAR makin bagus
//    -- KEBALIKAN dari cfg.jpeg_quality sensor (0-63, makin kecil makin bagus).
//    Jangan pakai JPEG_QUALITY di sini; 10 di skala ini = kualitas 10/100.
//    Terukur: q=10 -> 17,5 KB | q=40 -> 35,0 KB | q=63 -> 48,0 KB | q=80 -> 70,6 KB
// 2. Buffer keluaran fmt2jpg TERBATAS 128 KB. Pada q=95 hasilnya tepat 131.072 B
//    -- itu bukan file besar, itu file TERPOTONG. q=80 menyisakan margin 1,8x.
#define CV_EVIDENCE_JPEG_QUALITY 80      // skala jpge 1-100 (BUKAN skala sensor!)
#define CV_EVIDENCE_MAX_BYTES    131072  // plafon keras buffer fmt2jpg; >= ini = terpotong

// Backend HTTP upload endpoint
#define BACKEND_HOST         "192.168.8.100"   // same IP as MQTT broker / backend
#define BACKEND_PORT         80
#define SNAPSHOT_UPLOAD_PATH "/api/snapshot/upload"

// Hardware
#define IR_LED_PIN       13   // GPIO 13 -> MOSFET gate -> IR LED (active HIGH)
// 0-63, makin kecil makin bagus. HARUS 10 -- sama dengan test-wificam yang
// mengumpulkan dataset latih (test-wificam.ino:222 set_quality(s, 10)).
#define JPEG_QUALITY     10

// Frame yang dibuang tepat setelah esp_camera_init() supaya AWB/AEC OV2640 sempat
// konvergen -- knob kalibrasi lapangan, bukan angka sakral. Gejala bila kurang:
// gambar bersemu hijau pada snapshot pertama setelah boot atau setelah burst
// appetite (kamera di-init ulang di sana). Naikkan bila masih ada yang hijau;
// biaya ~130 ms/frame, sekali per init. 0 = matikan warm-up (perilaku lama).
#define CAM_WARMUP_FRAMES 5

// Benchmark sekali-jalan di setup(): ukur biaya fmt2jpg XGA GRAYSCALE -> JPEG.
// SUDAH DIJALANKAN 2026-07-29, hasilnya dipakai di CV_EVIDENCE_* di atas.
// Biarkan 0. Set 1 hanya bila mau mengukur ulang di board lain.
#define BENCH_FMT2JPG    0

// Timing
#define RECONNECT_INTERVAL  5000   // ms
#define HEARTBEAT_INTERVAL  60000  // ms

// AI-Thinker ESP32-CAM OV2640 pin mapping (DO NOT CHANGE)
#define PWDN_GPIO_NUM   32
#define RESET_GPIO_NUM  -1
#define XCLK_GPIO_NUM    0
#define SIOD_GPIO_NUM   26
#define SIOC_GPIO_NUM   27
#define Y9_GPIO_NUM     35
#define Y8_GPIO_NUM     34
#define Y7_GPIO_NUM     39
#define Y6_GPIO_NUM     36
#define Y5_GPIO_NUM     21
#define Y4_GPIO_NUM     19
#define Y3_GPIO_NUM     18
#define Y2_GPIO_NUM      5
#define VSYNC_GPIO_NUM  25
#define HREF_GPIO_NUM   23
#define PCLK_GPIO_NUM   22

#ifdef MODE_UJI
#include "serial_mqtt.h"   // Serial juga dikirim ke MQTT (sinila/test/node3/log)
#endif
