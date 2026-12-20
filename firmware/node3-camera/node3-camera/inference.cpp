// TFLite Micro glue -- model `ikan` v3 (MobileNetV2 a=0.35, 96x96x3 int8).
// Library: tflm_esp32 2.0.0 (eloquentarduino) -- lihat header node3-camera.ino.
#include "inference.h"
#include "config.h"
#include <esp_heap_caps.h>

#include <tensorflow/lite/micro/micro_mutable_op_resolver.h>
#include <tensorflow/lite/micro/micro_interpreter.h>
#include <tensorflow/lite/schema/schema_generated.h>

#include "model_int8.h"   // g_model / g_model_len

static const int kImg = 96;  // sisi input model (fix dari arsitektur, bukan knob)

static tflite::MicroInterpreter* s_interpreter = nullptr;
static TfLiteTensor*             s_input       = nullptr;
static TfLiteTensor*             s_output      = nullptr;

bool cv_model_init() {
  const tflite::Model* model = tflite::GetModel(g_model);
  if (model->version() != TFLITE_SCHEMA_VERSION) {
    Serial.printf("[CV] Schema mismatch: model %lu vs runtime %d\n",
                  (unsigned long)model->version(), TFLITE_SCHEMA_VERSION);
    return false;
  }

  // Ops = daftar AKTUAL dari inspeksi flatbuffer model_int8.tflite v3
  // (CONV_2D, DEPTHWISE_CONV_2D, ADD, MUL, MEAN, FULLY_CONNECTED, LOGISTIC).
  static tflite::MicroMutableOpResolver<7> resolver;
  resolver.AddConv2D();
  resolver.AddDepthwiseConv2D();
  resolver.AddAdd();
  resolver.AddMul();
  resolver.AddMean();
  resolver.AddFullyConnected();
  resolver.AddLogistic();

  const size_t arenaBytes = (size_t)CV_TENSOR_ARENA_KB * 1024;
  uint8_t* arena = (uint8_t*)heap_caps_malloc(arenaBytes, MALLOC_CAP_SPIRAM);
  if (!arena) {
    Serial.printf("[CV] PSRAM arena alloc %u KB FAILED\n", CV_TENSOR_ARENA_KB);
    return false;
  }

  static tflite::MicroInterpreter interpreter(model, resolver, arena, arenaBytes);
  if (interpreter.AllocateTensors() != kTfLiteOk) {
    Serial.println("[CV] AllocateTensors FAILED -- naikkan CV_TENSOR_ARENA_KB");
    return false;
  }
  s_interpreter = &interpreter;
  s_input       = interpreter.input(0);
  s_output      = interpreter.output(0);

  Serial.printf("[CV] Model %u KB, arena used %u / %u KB, input %dx%dx%d int8 "
                "(scale=%.4f zp=%d)\n",
                g_model_len / 1024,
                (unsigned)(interpreter.arena_used_bytes() / 1024),
                (unsigned)(arenaBytes / 1024),
                s_input->dims->data[1], s_input->dims->data[2], s_input->dims->data[3],
                s_input->params.scale, (int)s_input->params.zero_point);
  return true;
}

#ifdef MODE_UJI
uint32_t g_cv_pre_ms = 0, g_cv_invoke_ms = 0;  // UJI: rincian inferensi terakhir

#endif
float cv_infer_gray(const uint8_t* gray, int w, int h) {
#ifdef MODE_UJI
  uint32_t tPre = millis();
#endif
  if (!s_interpreter || !gray || w < kImg || h < kImg) return -1.0f;

  // Preprocess identik training (notebook v3): resize bilinear LANGSUNG ke 96x96
  // (tanpa center-crop -- aspek 4:3 di-squash, sama seperti tf.image.resize),
  // lalu replikasi grayscale ke 3 channel, kuantisasi dari scale/zp tensor input.
  const float sx = (float)w / kImg, sy = (float)h / kImg;
  const float inScale = s_input->params.scale;
  const int   inZp    = s_input->params.zero_point;
  int8_t* dst = s_input->data.int8;

  for (int oy = 0; oy < kImg; oy++) {
    float fy = (oy + 0.5f) * sy - 0.5f;              // half-pixel centers (TF2 default)
    int y0 = (int)floorf(fy); float wy = fy - y0;
    if (y0 < 0) { y0 = 0; wy = 0; }
    int y1 = (y0 + 1 < h) ? y0 + 1 : y0;
    for (int ox = 0; ox < kImg; ox++) {
      float fx = (ox + 0.5f) * sx - 0.5f;
      int x0 = (int)floorf(fx); float wx = fx - x0;
      if (x0 < 0) { x0 = 0; wx = 0; }
      int x1 = (x0 + 1 < w) ? x0 + 1 : x0;
      float p = (1 - wy) * ((1 - wx) * gray[y0 * w + x0] + wx * gray[y0 * w + x1])
              +      wy  * ((1 - wx) * gray[y1 * w + x0] + wx * gray[y1 * w + x1]);
      int q = (int)lroundf(p / inScale) + inZp;
      if (q < -128) q = -128; else if (q > 127) q = 127;
      int8_t v = (int8_t)q;
      int base = (oy * kImg + ox) * 3;
      dst[base] = v; dst[base + 1] = v; dst[base + 2] = v;
    }
  }

  uint32_t t0 = millis();
#ifdef MODE_UJI
  g_cv_pre_ms = t0 - tPre;
#endif
  if (s_interpreter->Invoke() != kTfLiteOk) {
    Serial.println("[CV] Invoke FAILED");
    return -1.0f;
  }
  float prob = (s_output->data.int8[0] - s_output->params.zero_point)
               * s_output->params.scale;
#ifndef MODE_UJI
  Serial.printf("[CV] P(ikan)=%.3f latency=%lums\n", prob, millis() - t0);
#else
  g_cv_invoke_ms = millis() - t0;
  Serial.printf("[CV] P(ikan)=%.3f preprocess=%lums invoke=%lums\n", prob,
                (unsigned long)g_cv_pre_ms, (unsigned long)g_cv_invoke_ms);
#endif
  return prob;
}
