#pragma once
#include <Arduino.h>
#include "config.h"   // MODE_UJI

// TFLite Micro runtime untuk model `ikan` (model_int8.h, v3).
// cv_model_init(): load model + alokasi tensor arena di PSRAM. Panggil SEKALI di setup().
// cv_infer_gray(): grayscale WxH -> resize bilinear 96x96 -> replikasi 3ch -> int8 -> P(ikan).
//                  Return [0..1], atau -1.0f bila gagal. Log latensi per inferensi ke Serial.
bool  cv_model_init();
float cv_infer_gray(const uint8_t* gray, int w, int h);
#ifdef MODE_UJI

// UJI: durasi preprocess (resize+kuantisasi) & Invoke() pada panggilan terakhir.
extern uint32_t g_cv_pre_ms, g_cv_invoke_ms;
#endif
