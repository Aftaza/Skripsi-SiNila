#include "sensors.h"
#include "config.h"
#include "ads_manager.h"
#include <OneWire.h>
#include <DallasTemperature.h>
#include <esp_task_wdt.h>
#include <algorithm>

static OneWire           oneWire(TEMP_PIN);
static DallasTemperature tempSensor(&oneWire);
static OneWire           boxOneWire(BOX_TEMP_PIN);
static DallasTemperature boxTempSensor(&boxOneWire);

// Runtime calibration — diupdate via sensors_calibrate()
static CalibrationData g_cal = {
  PH_V4, PH_V7, PH_V10, MQ135_R0, MQ135_RL_KOHM, TINGGI_SENSOR,
  MQ135_REG_A, MQ135_REG_B, MQ135_WARMUP_MS
};

// pH derived params — recomputed saat sensors_calibrate() dipanggil
static float g_ph_slope  = 0.0f;
static float g_ph_offset = 0.0f;

// Filter state
static float g_filtered_dist      = -1.0f; // jarak ultrasonik terfilter (-1 = belum di-seed)
static int   g_dist_reject_count  = 0;     // lompatan beruntun yang ditolak
static int   g_ul_invalid_streak  = 0;     // pembacaan invalid beruntun (untuk re-seed)

// MQ135 warmup
static unsigned long g_mq135_warmup_start = 0;

// DS18B20 non-blocking state
#define DS18B20_CONV_MS  200UL
static unsigned long g_temp_req_time  = 0;
static bool          g_temp_requested = false;

// Moving average windows
static float g_nh3_window[10]; static int g_nh3_idx = 0; static bool g_nh3_filled = false;
static float g_ph_window[10];  static int g_ph_idx  = 0; static bool g_ph_filled  = false;
static float g_temp_window[5]; static int g_temp_idx = 0; static bool g_temp_filled = false;

// ─── Internal helpers ────────────────────────────────────────────────────────

static float read_ph(float& out_voltage);   // fwd decl: dipakai sensors_read_ph() sebelum definisinya (baris 127)

static void recompute_ph_calibration() {
  float x1 = g_cal.ph_v4, x2 = g_cal.ph_v7, x3 = g_cal.ph_v10;
  float y1 = 4.0f, y2 = 7.0f, y3 = 10.0f;
  float xMean = (x1 + x2 + x3) / 3.0f;
  float yMean = (y1 + y2 + y3) / 3.0f;
  float num = (x1-xMean)*(y1-yMean) + (x2-xMean)*(y2-yMean) + (x3-xMean)*(y3-yMean);
  float den = (x1-xMean)*(x1-xMean) + (x2-xMean)*(x2-xMean) + (x3-xMean)*(x3-xMean);
  if (fabsf(den) < 0.0001f) {
    Serial.println("[CAL] ERROR: pH calibration points terlalu dekat — slope tidak dapat dihitung");
    return;
  }
  g_ph_slope  = num / den;
  g_ph_offset = yMean - (g_ph_slope * xMean);
  Serial.printf("[CAL] pH slope=%.4f intercept=%.4f\n", g_ph_slope, g_ph_offset);
}

static float get_moving_average(float* window, int& idx, bool& filled, int size, float new_val) {
  window[idx++] = new_val;
  if (idx >= size) { idx = 0; filled = true; }
  int count = filled ? size : idx;
  float total = 0;
  for (int i = 0; i < count; i++) total += window[i];
  return total / count;
}

// ─── Public API ──────────────────────────────────────────────────────────────

float sensors_read_ph(float& out_voltage) { return read_ph(out_voltage); }

void sensors_calibrate(const CalibrationData& c) {
  // F-09: same mutex as the ADS bus (F-03) guards g_cal/g_ph_slope/g_ph_offset —
  // recompute_ph_calibration() doesn't touch the ADS bus, so no nesting here.
  ads_bus_lock();
  g_cal = c;
  recompute_ph_calibration();
  ads_bus_unlock();
  Serial.printf("[CAL] Updated: ph_v4=%.3f v7=%.3f v10=%.3f r0=%.1f rl=%.1f tinggi=%.1f reg_a=%.4f reg_b=%.4f warmup_ms=%lu\n",
    c.ph_v4, c.ph_v7, c.ph_v10, c.mq135_r0, c.mq135_rl, c.tinggi_sensor,
    c.mq135_reg_a, c.mq135_reg_b, c.mq135_warmup_ms);
}

void sensors_init() {
  recompute_ph_calibration();
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);
  tempSensor.begin();
  boxTempSensor.begin();
  tempSensor.setResolution(10);
  boxTempSensor.setResolution(10);
  tempSensor.setWaitForConversion(false);
  boxTempSensor.setWaitForConversion(false);
  tempSensor.requestTemperatures();
  boxTempSensor.requestTemperatures();
  g_temp_req_time  = millis();
  g_temp_requested = true;
  g_mq135_warmup_start = millis();
}

// ─── Sensor read functions ────────────────────────────────────────────────────

// Median dari n sampel TERURUT. n genap -> rata-rata dua tengah; dulu diambil
// elemen ATAS (`s[n/2]`), bias sistematis ke jarak lebih jauh (level terbaca
// lebih rendah) justru saat pembacaan sedang terdegradasi.
static float ul_median(const float* sorted, int n) {
  return (n & 1) ? sorted[n / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) * 0.5f;
}

// Satu langkah filter jarak — murni, supaya bisa dicek tanpa hardware (lihat
// sensors_ultrasonic_selfcheck). Pola penolakannya SAMA dengan read_ph() di
// bawah: tolak lompatan yang mustahil secara fisik, TAPI setelah k tolakan
// beruntun terima, supaya perubahan sah tidak terkunci selamanya.
//
// EMA di sini hanya penghalus SESUDAH penolakan. Sebelumnya EMA adalah
// satu-satunya pertahanan, dan EMA tidak menolak outlier — ia menyebarkannya:
// satu ping buruk masuk 25% lalu meluruh ~30 detik, jadi gundukan yang terlihat
// di beberapa baris telemetri. Menolak dulu, baru menghaluskan.
static float ul_filter_step(float filtered, float median, int& reject_count) {
  if (filtered < 0.0f) { reject_count = 0; return median; }   // seed pertama
  if (fabsf(median - filtered) <= ULTRASONIC_MAX_JUMP_CM) {
    reject_count = 0;
    return filtered + ULTRASONIC_SMOOTH * (median - filtered);
  }
  if (++reject_count > ULTRASONIC_JUMP_ACCEPT) {              // bertahan = bukan spike,
    reject_count = 0;                                        // air memang pindah
    return median;
  }
  return filtered;                                           // spike: keluaran tidak bergerak
}

// tinggi_sensor dioper sebagai parameter (bukan baca g_cal langsung) — lihat
// catatan snapshot kalibrasi di sensors_read(): g_cal bisa berubah di tengah
// pembacaan saat perintah kalibrasi masuk dari task MQTT. air_temp_c dipakai
// untuk koreksi kecepatan suara (lihat ULTRASONIC_FALLBACK_TEMP_C di config.h).
static float read_ultrasonic_cm(float tinggi_sensor, float air_temp_c) {
  // c = 331.3 + 0.606*T m/s -> cm/us. Menggantikan konstanta 0.0343 (patokan 20 C).
  const float c_cm_us = (331.3f + 0.606f * air_temp_c) / 10000.0f;
  // Batas jauh: yang lebih ketat antara geometri tangki dan tinggi sensor.
  const float far_cm  = fminf(ULTRASONIC_MAX_CM, tinggi_sensor);

  float ul_samples[5];
  int   ul_count = 0;
  for (int i = 0; i < 5; i++) {
    digitalWrite(TRIG_PIN, LOW);
    delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH);
    delayMicroseconds(10);
    digitalWrite(TRIG_PIN, LOW);
    long  duration = pulseIn(ECHO_PIN, HIGH, ULTRASONIC_ECHO_TIMEOUT_US);
    float dist     = (duration > 0) ? (duration * c_cm_us / 2.0f) : -1.0f;
    // Gerbang fisik. Jendela lama 2..tinggi_sensor meloloskan dering probe
    // (jarak sangat pendek -> level melonjak NAIK) dan echo multipath dinding
    // (jarak sangat panjang -> level melonjak TURUN) sebagai data sah.
    bool ok = (dist >= ULTRASONIC_MIN_CM && dist <= far_cm);
    if (ok) ul_samples[ul_count++] = dist;
#if ULTRASONIC_DEBUG
    if (duration <= 0) Serial.printf("[UL] ping%d: tanpa echo\n", i);
    else if (!ok)      Serial.printf("[UL] ping%d: %.1f cm DITOLAK (di luar %.0f..%.0f)\n",
                                     i, dist, ULTRASONIC_MIN_CM, far_cm);
    else               Serial.printf("[UL] ping%d: %.1f cm ok\n", i, dist);
#endif
    delay(ULTRASONIC_PING_GAP_MS); // <60 ms: gaung ping SEBELUMNYA masih hidup
    esp_task_wdt_reset();
  }

  if (ul_count < ULTRASONIC_MIN_VALID) {
    // Terlalu sedikit echo sah. Saat permukaan berbusa, sampel yatim yang lolos
    // justru yang paling mungkin multipath — dulu ia jadi "median" dan masuk
    // filter dengan bobot penuh, sama seperti pembacaan bersih 5/5.
    // Keluar SEBELUM menyentuh g_filtered_dist (AUDIT Firmware, sensors.cpp:125
    // lama: bacaan gagal meracuni EMA dan terbaca sebagai "kolam kosong").
    // Jalur tidak-valid sudah punya fallback timer dari Phase 8.
    if (++g_ul_invalid_streak >= ULTRASONIC_RESEED_INVALID) g_filtered_dist = -1.0f;
    return WATER_LEVEL_INVALID;
  }
  g_ul_invalid_streak = 0;

  std::sort(ul_samples, ul_samples + ul_count);
  g_filtered_dist = ul_filter_step(g_filtered_dist,
                                   ul_median(ul_samples, ul_count),
                                   g_dist_reject_count);
  return tinggi_sensor - g_filtered_dist; // >= 0: far_cm <= tinggi_sensor menjaminnya
}

// Cek runnable saat boot — fungsi murni, tanpa hardware. Pola sama dengan
// drain_seq_selfcheck() di node1-water.ino.
void sensors_ultrasonic_selfcheck() {
  bool  all = true;
  int   rc  = 0;
  float f;

  f = ul_filter_step(-1.0f, 70.0f, rc);
  bool a = (fabsf(f - 70.0f) < 0.01f);
  Serial.printf("[SELFCHECK-UL] (a) seed pertama dipakai apa adanya: %s\n", a ? "PASS" : "FAIL");

  f = ul_filter_step(70.0f, 71.0f, rc);
  bool b = (f > 70.0f && f < 71.0f);
  Serial.printf("[SELFCHECK-UL] (b) gerakan wajar 1 cm dihaluskan -> %.2f: %s\n", f, b ? "PASS" : "FAIL");

  // (c) inti perbaikan: spike DITOLAK, keluaran tidak bergerak sama sekali.
  //     Dengan EMA lama, 70->20 cm menggeser keluaran 12.5 cm seketika.
  rc = 0;
  f  = ul_filter_step(70.0f, 20.0f, rc);
  bool c = (fabsf(f - 70.0f) < 0.01f);
  Serial.printf("[SELFCHECK-UL] (c) spike 70->20 cm ditolak, keluaran diam: %s\n", c ? "PASS" : "FAIL");

  // (d) tapi perubahan SAH tidak boleh terkunci selamanya.
  rc = 0; f = 70.0f;
  for (int i = 0; i <= ULTRASONIC_JUMP_ACCEPT; i++) f = ul_filter_step(f, 20.0f, rc);
  bool d = (fabsf(f - 20.0f) < 0.01f);
  Serial.printf("[SELFCHECK-UL] (d) 20 cm bertahan %d kali -> diterima (%.1f): %s\n",
                ULTRASONIC_JUMP_ACCEPT + 1, f, d ? "PASS" : "FAIL");

  float s4[4] = { 60.0f, 61.0f, 63.0f, 64.0f };
  float m = ul_median(s4, 4);
  bool e = (fabsf(m - 62.0f) < 0.01f);
  Serial.printf("[SELFCHECK-UL] (e) median n genap = 62.0 bukan 63.0, dapat %.1f: %s\n", m, e ? "PASS" : "FAIL");

  all = a && b && c && d && e;
  Serial.printf("[SELFCHECK-UL] %s\n", all ? "SEMUA LULUS" : "ADA YANG GAGAL");
}

static float read_ph(float& out_voltage) {
  // 20 sampel via ADS A0, sort, trimmed mean (buang 5 terbawah & 5 teratas)
  int16_t ph_samples[20];
  for (int i = 0; i < 20; i++) {
    ph_samples[i] = ads_read_channel(0);
    delay(10);
    esp_task_wdt_reset();
  }
  for (int i = 1; i < 20; i++) {
    int16_t key = ph_samples[i];
    int j = i - 1;
    while (j >= 0 && ph_samples[j] > key) { ph_samples[j+1] = ph_samples[j]; j--; }
    ph_samples[j+1] = key;
  }
  long total = 0;
  for (int i = 5; i < 15; i++) total += ph_samples[i];
#ifndef MODE_UJI
  float voltage = ads.computeVolts(total / 10.0f);
#else
  float voltage = ads_compute_volts(total / 10.0f);
#endif
  out_voltage = voltage;

  static float ph_last_valid   = 7.0f;
  static int   ph_reject_count = 0;

  // F-09: g_cal/g_ph_slope/g_ph_offset can be mutated concurrently by
  // sensors_calibrate() (called from the MQTT task). Snapshot them under the
  // same mutex that guards the ADS bus (F-03) — the lock is released before
  // any ads_read_channel() call elsewhere in this function, so it never nests.
  ads_bus_lock();
  float ph_v4 = g_cal.ph_v4, ph_v10 = g_cal.ph_v10;
  float slope = g_ph_slope, offset = g_ph_offset;
  ads_bus_unlock();

  float ph_v_lo = fminf(ph_v4, ph_v10) - 0.10f;
  float ph_v_hi = fmaxf(ph_v4, ph_v10) + 0.10f;
  if (voltage < ph_v_lo || voltage > ph_v_hi) return ph_last_valid;

  float ph_raw = constrain((slope * voltage) + offset, 0.0f, 14.0f);

  if (fabsf(ph_raw - ph_last_valid) < 1.5f) {
    ph_last_valid = ph_raw;
    ph_reject_count = 0;
  } else {
    if (++ph_reject_count > 5) { ph_last_valid = ph_raw; ph_reject_count = 0; }
    ph_raw = ph_last_valid;
  }
  return get_moving_average(g_ph_window, g_ph_idx, g_ph_filled, 10, ph_raw);
}

SensorData sensors_read(const char* mode, float b_nh3, int b_kotor, int b_bersih, float last_ph) {
  SensorData d{};

  // F-09 (lanjutan): `g_cal = c` di sensors_calibrate() adalah salinan struct —
  // BUKAN operasi atomik. Tanpa snapshot, pembacaan di bawah bisa melihat struct
  // robek (sebagian field lama, sebagian baru) saat perintah kalibrasi masuk.
  // Ambil sekali di sini, di luar loop ADS, supaya lock tidak pernah bersarang
  // dengan ads_read_channel() yang memakai mutex yang sama.
  ads_bus_lock();
  CalibrationData cal = g_cal;
  ads_bus_unlock();

  // ── MQ135 via ADS A2 (supply 5V) ──────────────────────────────────────────
  int16_t mq_samples[5];
  for (int i = 0; i < 5; i++) {
    mq_samples[i] = ads_read_channel(2);
    delay(10);
    esp_task_wdt_reset();
  }
  for (int i = 0; i < 4; i++)
    for (int j = i+1; j < 5; j++)
      if (mq_samples[j] < mq_samples[i]) { int16_t t=mq_samples[i]; mq_samples[i]=mq_samples[j]; mq_samples[j]=t; }
  int16_t mq_adc_raw = mq_samples[2]; // median

  bool mq_in_warmup = (millis() - g_mq135_warmup_start) < cal.mq135_warmup_ms;

  if (mq_in_warmup) {
    d.mq135_adc = 0; d.mq135_voltage = 0; d.mq135_rs = 0; d.mq135_ratio = 0; d.ammonia_ppm = 0;
    strcpy(d.ammonia_status, "BERSIH"); strcpy(d.mq135_status, "WARMUP");
  } else if (mq_adc_raw < 20) {
    d.mq135_adc = 0; d.mq135_voltage = 0; d.mq135_rs = 0; d.mq135_ratio = 0; d.ammonia_ppm = 0;
    strcpy(d.ammonia_status, "BERSIH"); strcpy(d.mq135_status, "ERROR");
  } else {
    d.mq135_adc = (float)mq_adc_raw;
#ifndef MODE_UJI
    float voltage = ads.computeVolts(mq_adc_raw);
#else
    float voltage = ads_compute_volts(mq_adc_raw);
#endif
    if (voltage < 0.01f) voltage = 0.01f;
    float rs = ((MQ135_VCC - voltage) / voltage) * cal.mq135_rl;
    if (rs < 0.01f) rs = 0.01f;
    d.mq135_voltage = voltage;
    d.mq135_rs = rs;
    d.mq135_ratio = rs / cal.mq135_r0;
    float ratio_c = constrain(d.mq135_ratio, 0.1f, 1000.0f);
    float nh3_raw = powf(ratio_c / cal.mq135_reg_a, 1.0f / cal.mq135_reg_b);
    if (isnan(nh3_raw) || isinf(nh3_raw) || nh3_raw < 0.0f || nh3_raw > 100.0f) nh3_raw = 0.0f;
    d.ammonia_ppm = get_moving_average(g_nh3_window, g_nh3_idx, g_nh3_filled, 10, nh3_raw);
    strcpy(d.ammonia_status, (d.ammonia_ppm >= b_nh3) ? "TINGGI" : "BERSIH");
    strcpy(d.mq135_status, "READY");
  }

  // ── pH: owned by TaskSampling — not read here; value comes from g_data via merge in TaskSensor
  // read_ph() remains available for TaskSampling to call directly.

  // ── DS18B20 non-blocking ──────────────────────────────────────────────────
  float temp = -1.0f, boxTemp = -1.0f;
  if (g_temp_requested && (millis() - g_temp_req_time >= DS18B20_CONV_MS)) {
    temp    = tempSensor.getTempCByIndex(0);
    boxTemp = boxTempSensor.getTempCByIndex(0);
    tempSensor.requestTemperatures();
    boxTempSensor.requestTemperatures();
    g_temp_req_time  = millis();
    g_temp_requested = true;
    esp_task_wdt_reset();
  }
  if (temp != DEVICE_DISCONNECTED_C && temp != 85.0f && temp >= -20.0f && temp <= 60.0f)
    d.temperature_value = get_moving_average(g_temp_window, g_temp_idx, g_temp_filled, 5, temp);
  else d.temperature_value = -1.0f;
  if (boxTemp != DEVICE_DISCONNECTED_C && boxTemp != 85.0f) d.box_temperature = boxTemp;
  else d.box_temperature = -1.0f;

  // ── Turbidity: sensor removed (oxidizes in aerated pond) — Phase 2 replaces via Node3 CV
  d.turbidity_adc     = 0;
  d.turbidity_voltage = 0.0f;
  strcpy(d.turbidity_status, "OFFLINE");

  // ── Water Level (ultrasonic) ──────────────────────────────────────────────
  // Suhu kolom udara untuk koreksi kecepatan suara — pakai DS18B20 suhu box
  // yang SUDAH terpasang (d.box_temperature = -1.0f bila tidak terbaca).
  float level = read_ultrasonic_cm(cal.tinggi_sensor,
                                   (d.box_temperature >= 0.0f) ? d.box_temperature
                                                               : ULTRASONIC_FALLBACK_TEMP_C);
  d.water_level_valid = (level != WATER_LEVEL_INVALID);
  d.water_level       = level; // saat tidak valid, ini WATER_LEVEL_INVALID (-1.0f);
                                // konsumen WAJIB cek water_level_valid, bukan rentang nilai ini.

  // ── Mode & Status ─────────────────────────────────────────────────────────
  strcpy(d.water_mode, mode);
  bool mq_error   = (strcmp(d.mq135_status, "ERROR") == 0);
  bool nh3_tinggi = (strcmp(d.mq135_status, "READY") == 0) && (d.ammonia_ppm >= b_nh3);
  bool is_warning = mq_error || nh3_tinggi || (last_ph < 6.5f || last_ph > 8.5f);
  strcpy(d.status_kolam, is_warning ? "WASPADA" : "NORMAL");

  return d;
}
