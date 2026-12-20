#pragma once
#include "config.h"
#ifndef MODE_UJI
#include <Adafruit_ADS1X15.h>
extern Adafruit_ADS1115 ads;
#else
// MODE_UJI (uji meja): ADS1115 TIDAK dipasang (uji hanya ultrasonik + relay valve).
// Pembacaan kanal selalu 0 -> pH memakai nilai valid terakhir, MQ135 berstatus ERROR.
// Mutex tetap ada karena sensors.cpp memakainya untuk mengunci data kalibrasi (F-09).
#include <Arduino.h>
// Konversi count -> volt skala GAIN_ONE (4.096 V / 32768), pengganti ads.computeVolts().
inline float ads_compute_volts(float raw) { return raw * 4.096f / 32768.0f; }
#endif

void ads_manager_init();

// Thread-safe read: takes the ADS bus mutex, reads channel ch, releases it (F-03).
int16_t ads_read_channel(uint8_t ch);

// Exposes the same mutex so sensors.cpp can also guard calibration state (F-09).
// CAUTION: never call ads_read_channel() (or lock again) while already holding
// this lock — it is a plain (non-recursive) mutex; nesting will self-deadlock.
void ads_bus_lock();
void ads_bus_unlock();
