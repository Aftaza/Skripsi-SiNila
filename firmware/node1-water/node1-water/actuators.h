#pragma once
#include <Arduino.h>

void actuators_init();
void valve_isi_set(bool open);
void valve_kuras_set(bool open);
void valve_sifon_set(bool open);
bool valve_isi_get();
bool valve_kuras_get();
// true bila salah satu valve sudah terbuka > VALVE_MAX_OPEN_MS — backstop
// stuck-open/failed-sensor, sensor-independent, berlaku di MANUAL & AUTO.
bool valve_open_too_long();

// Sidestream sampling pumps (dual-channel relay, failsafe OFF, mutually exclusive)
void pumps_init();
void pump_fill_set(bool on);   // FILL pond→container; forces DRAIN off first
void pump_drain_set(bool on);  // DRAIN container→waste; forces FILL off first
void pumps_all_off();
bool pump_fill_get();
bool pump_drain_get();
