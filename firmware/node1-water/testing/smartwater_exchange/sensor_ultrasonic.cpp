#include <Arduino.h>
#include "sensor_ultrasonic.h"
#include "config.h"

float tinggiAir = 0;
float filteredDistance = tinggi_sensor;

// =====================================
// BACA JARAK RAW
// =====================================

float bacaJarak() {

  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration =
    pulseIn(ECHO_PIN, HIGH, timeoutSensor);

  if (duration == 0)
    return tinggi_sensor;

  return duration * 0.0343f / 2.0f;
}

// =====================================
// MEDIAN FILTER
// =====================================

float bacaMedianUltrasonic() {

  float data[5];

  for (int i = 0; i < 5; i++) {

    data[i] = bacaJarak();
    delay(20);
  }

  for (int i = 0; i < 4; i++) {

    for (int j = i + 1; j < 5; j++) {

      if (data[j] < data[i]) {

        float temp = data[i];
        data[i] = data[j];
        data[j] = temp;
      }
    }
  }

  return data[2];
}

// =====================================
// MULAI SENSOR
// =====================================

void mulaiUltrasonic() {

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

// =====================================
// BACA SENSOR
// =====================================

void bacaUltrasonic() {

  float distance =
    bacaMedianUltrasonic();

  filteredDistance =
    ((1.0f - smoothing) * filteredDistance) +
    (smoothing * distance);

  tinggiAir =
    tinggi_sensor -
    filteredDistance;

  if (tinggiAir < 0)
    tinggiAir = 0;
}

// =====================================
// AMBIL HASIL
// =====================================

float ambilTinggiAir() {

  return tinggiAir;
}