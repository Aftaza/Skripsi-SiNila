#include <Arduino.h>
#ifndef KONTROL_RELAY_H
#define KONTROL_RELAY_H

void mulaiRelay();
void updateRelay();

// mode
void setModeAuto();
void setModeManual();

bool modeAutoAktif();

// isi
void relayIsiON();
void relayIsiOFF();

// kuras
void relayKurasON();
void relayKurasOFF();

// status
bool relayIsiAktif();
bool relayKurasAktif();

#endif