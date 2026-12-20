#include "config.h"

// =====================================
// WIFI
// =====================================

const char* ssid = "SMART_BIOFLOC";
const char* password = "12345678";

// =====================================
// ULTRASONIC
// =====================================

float tinggi_sensor = 120.0;

// =====================================
// PH BUFFER KALIBRASI
// =====================================

float V4  = 3.200;
float V7  = 2.832;
float V10 = 2.474;

// =====================================
// SUHU
// =====================================

float suhuAlpha = 0.20;

// =====================================
// TURBIDITY
// ADS1115 A1
// =====================================

float turbidityAlpha = 0.45;
int batasKotor  = 18500;
int batasBersih = 20000;

// =====================================
// MQ135
// ADS1115 A2
// =====================================

float RL = 10.0;
float R0 = 85.0;

// sementara masih dipakai
// sebelum regresi linier
float a = 116.6020682;
float b = -2.769034857;

float nh3Alpha = 0.0;
float batas_nh3 = 1.50;

// =====================================
// RELAY
// =====================================

float batas_bawah = 51.0;
float batas_atas = 59.0;

// =====================================
// LOGGER
// =====================================

unsigned long intervalSensor = 1000;