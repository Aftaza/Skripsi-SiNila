#include <Arduino.h>
#include "sensor_suhu.h"
#include "config.h"

#include <OneWire.h>
#include <DallasTemperature.h>

OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature ds18b20(&oneWire);

float nilaiSuhu = 0.0;
float filteredSuhu = 0.0;
bool suhuPertama = true;

unsigned long lastRequest = 0;
bool suhuRequested = false;

// =====================================
// MULAI SENSOR
// =====================================

void mulaiSuhu() {

  ds18b20.begin();

  ds18b20.setResolution(10);
  ds18b20.setWaitForConversion(false);

  ds18b20.requestTemperatures();
  suhuRequested = true;
  lastRequest = millis();
}

// =====================================
// BACA SENSOR
// =====================================

void bacaSuhu() {

  if (suhuRequested &&
      millis() - lastRequest >= 200) {

    float suhuRaw =
      ds18b20.getTempCByIndex(0);

    if (suhuRaw != DEVICE_DISCONNECTED_C &&
        suhuRaw > -20 &&
        suhuRaw < 80) {

      // pembacaan pertama
      if (suhuPertama) {

        filteredSuhu = suhuRaw;
        suhuPertama = false;
      }
      else {

        filteredSuhu =
          ((1.0f - suhuAlpha) *
          filteredSuhu) +
          (suhuAlpha *
          suhuRaw);
      }

      nilaiSuhu =
        filteredSuhu;
    }

    ds18b20.requestTemperatures();
    lastRequest = millis();
  }
}

// =====================================
// AMBIL HASIL
// =====================================

float ambilSuhu() {

  return nilaiSuhu;
}