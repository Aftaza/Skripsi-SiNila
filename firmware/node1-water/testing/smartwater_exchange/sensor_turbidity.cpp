#include <Arduino.h>
#include <Wire.h>

#include "sensor_turbidity.h"
#include "config.h"
#include "ads_manager.h"

// =====================================
// VARIABLE
// =====================================

int16_t turbidityADC = 0;

String statusTurbidity =
    "BERSIH";

float filteredTurbidity =
    -1;

// =====================================
// MULAI SENSOR
// =====================================

void mulaiTurbidity()
{
    Serial.println(
        "Turbidity ADS1115 siap");
}

// =====================================
// BACA SENSOR
// =====================================

void bacaTurbidity()
{
    long total = 0;

    // =====================================
    // MULTI SAMPLE
    // =====================================

    for (int i = 0; i < 10; i++)
    {
        total +=
            ads.readADC_SingleEnded(1); // pin A1 ads11115

        delay(5);
    }

    float adcRaw =
        total / 10.0f;

    // =====================================
    // EMA FILTER
    // =====================================

    if (filteredTurbidity < 0)
    {
        filteredTurbidity =
            adcRaw;
    }
    else
    {
        filteredTurbidity =
            ((1.0f -
              turbidityAlpha) *
             filteredTurbidity) +

            (turbidityAlpha *
             adcRaw);
    }

    turbidityADC =
        (int16_t)
            filteredTurbidity;

    // =====================================
    // HYSTERESIS
    // =====================================

    if (turbidityADC <=
        batasKotor)
    {
        statusTurbidity =
            "KOTOR";
    }

    else if (
        turbidityADC >=
        batasBersih)
    {
        statusTurbidity =
            "BERSIH";
    }
}

// =====================================
// AMBIL DATA
// =====================================

int16_t ambilTurbidityADC()
{
    return turbidityADC;
}

String ambilStatusTurbidity()
{
    return statusTurbidity;
}