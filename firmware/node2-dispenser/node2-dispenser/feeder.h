#pragma once
#include <Arduino.h>
#include "config.h"   // MODE_UJI

struct FeederStatus {
  int   feed_amount;                // total dispense events since boot
  float feed_level;                 // cm from sensor to feed surface; -1 = error
  bool  override_status;            // true = skip next scheduled feed
  int   duration_seconds;           // actual dispense duration in seconds
  int   adaptive_duration_seconds;  // 0 = not set; >0 = use this instead of FEED_HOLD_MS
  bool  schedule_enabled;           // true = automatic feeding schedule is active
  bool  ntp_synced;                 // true if NTP wall-clock is valid
  int   dispense_angle;             // servo angle when opening valve (degrees)
};

void         feeder_init();
void         feeder_tick();
void         feeder_set_override(bool override_on);
void         feeder_set_adaptive_duration(int seconds);
void         feeder_set_dispense_angle(int angle);
void         feeder_set_schedule_enabled(bool enabled);
void         feeder_set_schedules(int count, const uint8_t hours[], const uint8_t minutes[]);
#ifndef MODE_UJI
void         feeder_trigger_manual();
#else
// UJI (firmware pengujian): jejak waktu satu dosis, millis() perangkat.
struct FeederUji {
  uint32_t uji_id;         // "uji_id" dari payload feed/command (0 = jadwal/tanpa id)
  uint32_t t_rx;           // pesan MQTT tiba (0 = dosis terjadwal)
  uint32_t t_tick;         // TaskFeeder mengambil flag (tick 1 dtk)
  uint32_t t_servo_open;   // setelah servo.write(sudut buka)
  uint32_t t_servo_close;  // setelah servo.write(sudut tutup)
  uint32_t t_done;         // MEASURING selesai -> telemetri dijadwalkan
  int      hold_ms;
};
void         feeder_trigger_manual(uint32_t uji_id, uint32_t t_rx);
bool         feeder_consume_uji(FeederUji* out);
#endif
FeederStatus feeder_get_status();
bool         feeder_consume_publish_flag(); // returns true once after each feed event
