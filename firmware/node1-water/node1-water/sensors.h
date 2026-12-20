#pragma once
#include <Arduino.h>

// Sentinel tinggi_air saat HC-SR04 tidak melapor echo valid sama sekali
// (ul_count == 0 di read_ultrasonic_cm). Sebelumnya fungsi ini diam-diam
// mengembalikan tinggi_sensor (bacaan tersimulasi "kolam penuh sensor mati"
// -> tinggi_air ~0 -> dibaca sebagai "kolam kosong"). Semua konsumen
// water_level (interlock, drain sequence) WAJIB memeriksa water_level_valid,
// bukan menyimpulkan validitas dari nilai water_level itu sendiri — angka ini
// bisa kebetulan jatuh di bawah/atas ambang manapun.
#define WATER_LEVEL_INVALID (-1.0f)

struct SensorData {
  float mq135_adc;
  float mq135_voltage;
  float mq135_rs;
  float mq135_ratio;
  float ammonia_ppm;
  char  ammonia_status[8];   // "BERSIH" | "TINGGI"
  char  mq135_status[8];     // "WARMUP" | "READY" | "ERROR"
  float ph_voltage;
  float ph_value;
  float temperature_value;
  float box_temperature;
  int   turbidity_adc;
  float turbidity_voltage;
  char  turbidity_status[8]; // "BERSIH" | "KOTOR"
  float water_level;
  bool  water_level_valid;   // false bila HC-SR04 tidak dapat echo valid sama sekali
  bool  valve_isi_status;
  bool  valve_kuras_status;
  char  water_mode[8];       // "AUTO" | "MANUAL"
  char  status_kolam[8];     // "NORMAL" | "WASPADA"
  // ── Sidestream sampling (Phase 1) ─────────────────────────────────────────
  float ph_age_sec;          // seconds since last fresh pH sample
  bool  ph_settled;          // was last pH read fully settled?
  char  sampling_state[8];   // "IDLE"|"RINSE"|"FILL"|"SETTLE"|"READ"|"DRAIN"|"MANUAL"
  char  sampling_mode[8];    // "AUTO" | "MANUAL"
  bool  pump_fill_status;    // FILL pump on/off
  bool  pump_drain_status;   // DRAIN pump on/off
};

struct CalibrationData {
  float ph_v4;
  float ph_v7;
  float ph_v10;
  float mq135_r0;
  float mq135_rl;
  float tinggi_sensor;
  float mq135_reg_a;
  float mq135_reg_b;
  unsigned long mq135_warmup_ms;
};

void sensors_init();
void sensors_calibrate(const CalibrationData& c);
SensorData sensors_read(const char* mode, float b_nh3, int b_kotor, int b_bersih, float last_ph);
float sensors_read_ph(float& out_voltage);  // for TaskSampling (read_ph is static)
void sensors_ultrasonic_selfcheck();        // cek boot filter ultrasonik (tanpa hardware)
