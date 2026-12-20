#include <Arduino.h>
#include <Wire.h>

#include "sensor_mq135.h"
#include "config.h"
#include "ads_manager.h"

// =====================================
// VARIABLE
// =====================================

int16_t mqADC = 0;

float rs = 0;
float ratio = 0;
float nh3ppm = 0;

float filteredNH3 = -1;

String statusNH3 =
    "AMAN";

// =====================================
// MEDIAN FILTER
// =====================================

int16_t bacaMedianMQ135()
{
    int16_t sample[5];

    for (int i = 0; i < 5; i++)
    {
        sample[i] =
            ads.readADC_SingleEnded(2);

        delay(10);
    }

    // sorting ascending
    for (int i = 0; i < 4; i++)
    {
        for (int j = i + 1; j < 5; j++)
        {
            if (sample[j] < sample[i])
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

    // ambil median
    return sample[2];
}

// =====================================
// MULAI SENSOR
// =====================================

void mulaiMQ135()
{
    Serial.println(
        "MQ135 ADS1115 siap");
}

// =====================================
// BACA SENSOR
// =====================================

void bacaMQ135()
{
    mqADC =
        bacaMedianMQ135();

    // =====================================
    // PROTEKSI ADC ERROR
    // =====================================

    if (mqADC < 20)
    {
        mqADC = 0;

        rs = 0;
        ratio = 0;
        nh3ppm = 0;

        statusNH3 =
            "AMAN";

        return;
    }

    // =====================================
    // HITUNG VOLTAGE ADS1115
    // =====================================

    float voltage =
        ads.computeVolts(
            mqADC);

    // safety
    voltage =
        max(
            voltage,
            0.01f);

    // =====================================
    // HITUNG RS
    // MQ135 supply 5V
    // =====================================

    float vcc = 5.0f;

    rs =
        ((vcc -
          voltage) /
         voltage) *
        RL;

    rs =
        max(
            rs,
            0.01f);

    // =====================================
    // HITUNG RATIO
    // =====================================

    ratio =
        rs / R0;

    ratio =
        constrain(
            ratio,
            0.1f,
            1000.0f);

    // =====================================
    // NH3 RAW
    // =====================================

    float nh3Raw =
        pow(
            (ratio / a),
            (1.0f / b));

    // proteksi nilai aneh
    if (isnan(nh3Raw) ||
        isinf(nh3Raw) ||
        nh3Raw < 0 ||
        nh3Raw > 100)
    {
        nh3Raw =
            nh3ppm;
    }

    // =====================================
    // FILTER EMA
    // =====================================

    if (nh3Alpha <= 0.0f)
    {
        nh3ppm =
            nh3Raw;
    }
    else
    {
        if (filteredNH3 < 0)
        {
            filteredNH3 =
                nh3Raw;
        }
        else
        {
            filteredNH3 =
                ((1.0f -
                  nh3Alpha) *
                 filteredNH3) +

                (nh3Alpha *
                 nh3Raw);
        }

        nh3ppm =
            filteredNH3;
    }

    // =====================================
    // STATUS NH3
    // =====================================

    if (nh3ppm >=
        batas_nh3)
    {
        statusNH3 =
            "TINGGI";
    }
    else
    {
        statusNH3 =
            "AMAN";
    }

    // =====================================
    // DEBUG
    // =====================================

    Serial.print("MQ ADC : ");
    Serial.print(mqADC);

    Serial.print(" | RS : ");
    Serial.print(rs, 2);

    Serial.print(" | Ratio : ");
    Serial.print(ratio, 3);

    Serial.print(" | NH3 : ");
    Serial.println(nh3ppm, 3);
}

// =====================================
// AMBIL HASIL
// =====================================

float ambilNH3()
{
    return nh3ppm;
}

int16_t ambilMQADC()
{
    return mqADC;
}

float ambilMQRS()
{
    return rs;
}

float ambilMQRatio()
{
    return ratio;
}

String ambilStatusNH3()
{
    return statusNH3;
}