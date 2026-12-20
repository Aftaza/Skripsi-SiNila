#include "data_logger.h"

#include <Arduino.h>

#include "sensor_ultrasonic.h"
#include "sensor_ph.h"
#include "sensor_suhu.h"
#include "sensor_turbidity.h"
#include "sensor_mq135.h"

#include "kontrol_relay.h"

// =====================================
// HEADER CSV
// =====================================

String csvData =
"time_ms, tinggi_air, suhu, "
"ph, ph_volt, ph_slope, ph_intercept, "
"nh3, mq_adc, mq_rs, mq_ratio, "
"turbidity_adc, status_turbidity, "
"status_nh3, relay_isi, relay_kuras\n";

// =====================================
// UPDATE LOGGER
// =====================================

void updateLogger()
{
    char row[350];

    snprintf(
        row,
        sizeof(row),

        "%lu, %.2f, %.2f, %.3f, %.3f, %.4f, %.4f, %.3f, %d, %.2f, %.3f, %d, %s, %s, %s, %s\n",

        millis(),

        // ultrasonic
        ambilTinggiAir(),

        // suhu
        ambilSuhu(),

        // pH
        ambilPH(),
        ambilVoltPH(),
        ambilPHSlope(),
        ambilPHIntercept(),

        // MQ135
        ambilNH3(),
        ambilMQADC(),
        ambilMQRS(),
        ambilMQRatio(),

        // turbidity
        ambilTurbidityADC(),
        ambilStatusTurbidity().c_str(),

        // status NH3
        ambilStatusNH3().c_str(),

        // relay
        relayIsiAktif() ? "ON" : "OFF",
        relayKurasAktif() ? "ON" : "OFF");

    csvData += row;

    // =====================================
    // LIMIT RAM ESP32
    // =====================================

    if (csvData.length() > 12000)
    {
        csvData =
            "time_ms, tinggi_air, suhu, "
            "ph, ph_volt, ph_slope, ph_intercept, "
            "nh3, mq_adc, mq_rs, mq_ratio, "
            "turbidity_adc, status_turbidity, "
            "status_nh3, relay_isi, relay_kuras\n";
    }
}

// =====================================
// AMBIL CSV
// =====================================

String ambilCSV()
{
    return csvData;
}