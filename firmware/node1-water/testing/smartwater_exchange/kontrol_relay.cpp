#include <Arduino.h>
#include "kontrol_relay.h"
#include "config.h"
#include "sensor_ultrasonic.h"

bool autoMode = true;

bool statusIsi = false;
bool statusKuras = false;

// =====================================
// MULAI RELAY
// =====================================

void mulaiRelay() {

  pinMode(RELAY_ISI, OUTPUT);
  pinMode(RELAY_KURAS, OUTPUT);

  digitalWrite(RELAY_ISI, HIGH);
  digitalWrite(RELAY_KURAS, HIGH);
}

// =====================================
// RELAY ISI
// =====================================

void relayIsiON() {

  digitalWrite(RELAY_ISI, LOW);
  statusIsi = true;
}

void relayIsiOFF() {

  digitalWrite(RELAY_ISI, HIGH);
  statusIsi = false;
}

// =====================================
// RELAY KURAS
// =====================================

void relayKurasON() {

  digitalWrite(RELAY_KURAS, LOW);
  statusKuras = true;
}

void relayKurasOFF() {

  digitalWrite(RELAY_KURAS, HIGH);
  statusKuras = false;
}

// =====================================
// MODE
// =====================================

void setModeAuto() {

  autoMode = true;
}

void setModeManual() {

  autoMode = false;
}

bool modeAutoAktif() {

  return autoMode;
}

// =====================================
// AUTO CONTROL
// =====================================

void updateRelay() {

  if (!autoMode)
    return;

  float tinggiAir =
    ambilTinggiAir();

  // isi air
  if (tinggiAir <= batas_bawah) {

    relayIsiON();
    relayKurasOFF();
  }

  // stop isi
  else if (
    tinggiAir >= batas_atas) {

    relayIsiOFF();
  }
}

// =====================================
// STATUS
// =====================================

bool relayIsiAktif() {

  return statusIsi;
}

bool relayKurasAktif() {

  return statusKuras;
}