#include <Arduino.h>
#include <Wire.h>

#include "ads_manager.h"

// =====================================
// OBJECT ADS1115 GLOBAL
// =====================================

Adafruit_ADS1115 ads;

// =====================================
// MULAI ADS1115
// =====================================

void mulaiADS()
{
    if (!ads.begin())
    {
        Serial.println("ADS1115 gagal!");
        while (1);
    }

    // =====================================
    // GAIN
    // Range 0 - 4.096V
    // =====================================

    ads.setGain(GAIN_ONE);

    Serial.println("ADS1115 siap");
}