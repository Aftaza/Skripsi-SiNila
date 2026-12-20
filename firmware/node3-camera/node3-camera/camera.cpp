#include "camera.h"
#include "config.h"

static bool init_with(pixformat_t fmt, framesize_t fs) {
  // WAJIB zero-init: camera_config_t punya fb_location, grab_mode, conv_mode,
  // sccb_i2c_port yang TIDAK di-set di bawah. Tanpa "= {}" isinya sampah stack
  // -> perilaku kamera tak deterministik (bisa jalan di meja, gagal setelah
  // perubahan kode lain menggeser stack).
  camera_config_t cfg = {};
  cfg.ledc_channel = LEDC_CHANNEL_0;
  cfg.ledc_timer   = LEDC_TIMER_0;
  cfg.pin_d0 = Y2_GPIO_NUM; cfg.pin_d1 = Y3_GPIO_NUM;
  cfg.pin_d2 = Y4_GPIO_NUM; cfg.pin_d3 = Y5_GPIO_NUM;
  cfg.pin_d4 = Y6_GPIO_NUM; cfg.pin_d5 = Y7_GPIO_NUM;
  cfg.pin_d6 = Y8_GPIO_NUM; cfg.pin_d7 = Y9_GPIO_NUM;
  cfg.pin_xclk     = XCLK_GPIO_NUM;
  cfg.pin_pclk     = PCLK_GPIO_NUM;
  cfg.pin_vsync    = VSYNC_GPIO_NUM;
  cfg.pin_href     = HREF_GPIO_NUM;
  cfg.pin_sccb_sda = SIOD_GPIO_NUM;
  cfg.pin_sccb_scl = SIOC_GPIO_NUM;
  cfg.pin_pwdn     = PWDN_GPIO_NUM;
  cfg.pin_reset    = RESET_GPIO_NUM;
  cfg.xclk_freq_hz = 20000000;
  cfg.pixel_format = fmt;
  cfg.frame_size   = fs;
  cfg.jpeg_quality = JPEG_QUALITY;
  cfg.fb_count     = psramFound() ? 2 : 1;
  // Eksplisit, jangan bergantung pada nilai default: arena TFLM sudah menempati
  // PSRAM, frame buffer ikut ke PSRAM bila ada supaya DRAM internal tetap lega.
  cfg.fb_location  = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  // JPEG (snapshot/dataset) WAJIB LATEST -- sama dengan default library esp32cam
  // (esp32cam-main/src/internal/config.cpp:31) yang dipakai test-wificam saat
  // mengumpulkan dataset dan tidak pernah bermasalah. WHEN_EMPTY menyimpan frame
  // lama di antrean ("first 'fb_count' frames might be old", esp_camera.h:89) lalu
  // menyajikannya ke snapshot BERIKUTNYA: gambar yang diunggah adalah pose kamera
  // dan pencahayaan dari sebelum servo bergerak. Tak terlihat saat dataset (snapshot
  // beruntun tiap 2 detik -- frame basi cuma 2 detik) tapi fatal untuk klik manual.
  //
  // GRAYSCALE (burst appetite) SENGAJA tetap WHEN_EMPTY: capture back-to-back jadi
  // frame tak sempat basi, dan DMA berhenti selama inferensi 1068 ms sehingga tidak
  // rebutan bandwidth PSRAM dengan arena TFLM -- timing burst tetap seperti yang
  // sudah dikalibrasi di config.h.
  cfg.grab_mode    = (fmt == PIXFORMAT_JPEG) ? CAMERA_GRAB_LATEST : CAMERA_GRAB_WHEN_EMPTY;

  esp_err_t err = esp_camera_init(&cfg);
  if (err != ESP_OK) {
    Serial.printf("[Camera] Init failed: 0x%x\n", err);
    return false;
  }

  // Buang frame pertama: AWB/AEC OV2640 belum konvergen sesaat setelah init, dan
  // frame-frame itulah yang bersemu hijau. Kamera di-init ulang tiap burst appetite
  // (bukan cuma saat boot) dan TaskSnapshot bisa merebut mutex 50 ms setelahnya --
  // jadi grab_mode LATEST saja TIDAK cukup, frame hijau harus dibuang di sini.
  // Murni timing, TIDAK menyentuh register sensor: distribusi gambar terhadap
  // dataset latih tidak bergeser (lihat catatan "JANGAN tambahkan tuning sensor").
  for (int i = 0; i < CAM_WARMUP_FRAMES; i++) {
    camera_fb_t* warm = esp_camera_fb_get();
    if (!warm) break;
    esp_camera_fb_return(warm);
  }

  Serial.printf("[Camera] OV2640 initialized (%s), warm-up %d frame dibuang\n",
                fmt == PIXFORMAT_JPEG ? "XGA JPEG" : "XGA GRAYSCALE", CAM_WARMUP_FRAMES);
  return true;
}

// XGA 1024x768 -- WAJIB sama dengan firmware yang mengumpulkan dataset latih
// (test-wificam.ino:173, Resolution::find(1024, 768)). Sebelumnya QVGA 320x240:
//   - inferensi ikan: rasio penurunan skala ke 96x96 jadi 3.3x, bukan 10.7x seperti
//     saat latih -> pola aliasing beda -> input di luar distribusi.
//   - deteksi sisa pakan: grid 8x6 backend jadi sel 40x40 yang DIPERBESAR ke 128x128;
//     di XGA selnya tepat 1024/8 = 768/6 = 128 px, tanpa resampling sama sekali.
// JANGAN tambahkan tuning sensor (sharpness/gamma/lenc) dari node3-data-cam:
// test-wificam tidak memakainya, jadi menambahkannya justru bikin mismatch baru.
bool camera_init()      { return init_with(PIXFORMAT_JPEG,      FRAMESIZE_XGA); }
bool camera_init_gray() { return init_with(PIXFORMAT_GRAYSCALE, FRAMESIZE_XGA); }

void camera_deinit() { esp_camera_deinit(); }

camera_fb_t* camera_capture() {
  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) Serial.println("[Camera] Frame capture failed");
  return fb;
}

void camera_release_frame(camera_fb_t* fb) {
  if (fb) esp_camera_fb_return(fb);
}
