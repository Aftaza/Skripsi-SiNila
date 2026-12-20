#pragma once
#include <Arduino.h>
#include "esp_camera.h"

bool         camera_init();        // mode default: JPEG (snapshot/upload)
bool         camera_init_gray();   // mode inferensi: GRAYSCALE QVGA (Phase 4B)
void         camera_deinit();      // wajib sebelum ganti mode
camera_fb_t* camera_capture();
void         camera_release_frame(camera_fb_t* fb);
