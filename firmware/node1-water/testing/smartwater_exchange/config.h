#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

// =====================================
// WIFI ACCESS POINT
// =====================================

extern const char* ssid;
extern const char* password;

// =====================================
// PIN
// =====================================

#define TRIG_PIN 18
#define ECHO_PIN 19

// =====================================
// ULTRASONIC
// =====================================

extern float tinggi_sensor;

const float smoothing = 0.25;
const uint32_t timeoutSensor = 70000;

// =====================================
// PH
// ADS1115 A0
// =====================================

extern float V4;
extern float V7;
extern float V10;

// =====================================
// SUHU
// =====================================

#define ONE_WIRE_BUS 4

extern float suhuAlpha;

// =====================================
// TURBIDITY
// ADS1115 A1
// =====================================

extern float turbidityAlpha;

extern int batasKotor;
extern int batasBersih;

// =====================================
// MQ135
// ADS1115 A2
// =====================================

extern float RL;
extern float R0;

extern float a;
extern float b;

extern float nh3Alpha;
extern float batas_nh3;

// =====================================
// RELAY
// =====================================

#define RELAY_ISI 27
#define RELAY_KURAS 14

extern float batas_bawah;
extern float batas_atas;

// =====================================
// TIMER LOGGER
// =====================================

extern unsigned long intervalSensor;

#endif