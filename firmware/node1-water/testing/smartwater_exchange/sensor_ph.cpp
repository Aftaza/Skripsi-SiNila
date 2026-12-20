#include <Arduino.h>
#include <Wire.h>

#include "sensor_ph.h"
#include "config.h"
#include "ads_manager.h"

// =====================================
// VARIABLE
// =====================================

float nilaiPH = 7.0;
float voltPH = 0.0;

// hasil regresi
float phSlope = 0.0;
float phIntercept = 0.0;

// =====================================
// FILTER
// =====================================

const int SAMPLE = 20;
int16_t sample[SAMPLE];

// =====================================
// MULAI SENSOR PH
// =====================================

void mulaiPH()
{
    // =====================================
    // REGRESI LINEAR 3 TITIK
    // =====================================

    // x = voltage
    float x1 = V4;
    float x2 = V7;
    float x3 = V10;

    // y = pH
    float y1 = 4.0;
    float y2 = 7.0;
    float y3 = 10.0;

    // rata-rata
    float xMean =
        (x1 + x2 + x3) / 3.0;

    float yMean =
        (y1 + y2 + y3) / 3.0;

    // pembilang regresi
    float numerator =
        ((x1 - xMean) * (y1 - yMean)) +
        ((x2 - xMean) * (y2 - yMean)) +
        ((x3 - xMean) * (y3 - yMean));

    // penyebut regresi
    float denominator =
        ((x1 - xMean) * (x1 - xMean)) +
        ((x2 - xMean) * (x2 - xMean)) +
        ((x3 - xMean) * (x3 - xMean));

    // proteksi error
    if (denominator == 0)
    {
        Serial.println("Error kalibrasi pH!");
        return;
    }

    // slope
    phSlope =
        numerator /
        denominator;

    // intercept
    phIntercept =
        yMean -
        (phSlope * xMean);

    // =====================================
    // DEBUG REGRESI
    // =====================================

    Serial.println();
    Serial.println("===== KALIBRASI pH =====");

    Serial.print("V4  : ");
    Serial.println(V4, 3);

    Serial.print("V7  : ");
    Serial.println(V7, 3);

    Serial.print("V10 : ");
    Serial.println(V10, 3);

    Serial.print("Slope : ");
    Serial.println(phSlope, 4);

    Serial.print("Intercept : ");
    Serial.println(phIntercept, 4);

    Serial.println("========================");
}

// =====================================
// BACA SENSOR PH
// =====================================

void bacaPH()
{
    // =====================================
    // AMBIL SAMPLE
    // =====================================

    for (int i = 0; i < SAMPLE; i++)
    {
        sample[i] =
            ads.readADC_SingleEnded(0);

        delay(10);
    }

    // =====================================
    // SORTING ASCENDING
    // =====================================

    for (int i = 0; i < SAMPLE - 1; i++)
    {
        for (int j = i + 1; j < SAMPLE; j++)
        {
            if (sample[i] > sample[j])
            {
                int16_t temp =
                    sample[i];

                sample[i] =
                    sample[j];

                sample[j] =
                    temp;
            }
        }
    }

    // =====================================
    // TRIMMED MEDIAN
    // Buang noise ekstrim
    // =====================================

    long total = 0;

    for (int i = 5; i < 15; i++)
    {
        total += sample[i];
    }

    float adcMedian =
        total / 10.0;

    // =====================================
    // ADC → VOLT
    // =====================================

    voltPH =
        ads.computeVolts(adcMedian);

    // =====================================
    // VOLT → pH
    // =====================================

    float phRaw =
        (phSlope * voltPH) +
        phIntercept;

    // constrain 0–14
    nilaiPH =
        constrain(
            phRaw,
            0.0,
            14.0);
}

// =====================================
// AMBIL DATA
// =====================================

float ambilPH()
{
    return nilaiPH;
}

float ambilVoltPH()
{
    return voltPH;
}

// =====================================
// AMBIL HASIL REGRESI
// =====================================

float ambilPHSlope()
{
    return phSlope;
}

float ambilPHIntercept()
{
    return phIntercept;
}