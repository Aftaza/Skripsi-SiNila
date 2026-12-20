#include "camera.h"
#include "config.h"

bool camera_init() {
  camera_config_t cfg;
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
  cfg.pixel_format = PIXFORMAT_JPEG;
  cfg.frame_size   = FRAMESIZE_SVGA;   // 800x600, naik dari QVGA 320x240
  cfg.jpeg_quality = JPEG_QUALITY;     // 10 (kualitas tinggi)
  cfg.fb_count     = psramFound() ? 2 : 1;

  esp_err_t err = esp_camera_init(&cfg);
  if (err != ESP_OK) {
    Serial.printf("[Camera] Init failed: 0x%x\n", err);
    return false;
  }

  // Tuning sensor OV2640 untuk kondisi kolam bioflok (cahaya ambient)
  sensor_t *s = esp_camera_sensor_get();
  if (s) {
    s->set_whitebal(s, 1);                   // auto white balance ON
    s->set_awb_gain(s, 1);                   // AWB gain control ON
    s->set_wb_mode(s, 0);                    // mode AWB: auto
    s->set_exposure_ctrl(s, 1);              // auto exposure ON
    s->set_aec2(s, 1);                       // DSP AEC (lebih stabil)
    s->set_ae_level(s, 0);                   // AE level: netral
    s->set_gain_ctrl(s, 1);                  // auto gain ON
    s->set_gainceiling(s, GAINCEILING_4X);   // batas gain 4x (cegah noise berlebih)
    s->set_brightness(s, 1);                 // brightness +1
    s->set_contrast(s, 1);                   // contrast +1
    s->set_saturation(s, 1);                 // saturation +1 (warna lebih kaya)
    s->set_sharpness(s, 2);                  // sharpness maksimal OV2640
    s->set_bpc(s, 1);                        // bad pixel correction ON
    s->set_wpc(s, 1);                        // white pixel correction ON
    s->set_raw_gma(s, 1);                    // gamma correction ON
    s->set_lenc(s, 1);                       // lens correction (vignette reduction)
    s->set_dcw(s, 1);                        // downsize crop enable
    s->set_colorbar(s, 0);                   // no test pattern
  }

  Serial.println("[Camera] OV2640 initialized (SVGA 800x600, quality=10)");
  return true;
}

camera_fb_t* camera_capture() {
  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) Serial.println("[Camera] Frame capture failed");
  return fb;
}

void camera_release_frame(camera_fb_t* fb) {
  if (fb) esp_camera_fb_return(fb);
}
