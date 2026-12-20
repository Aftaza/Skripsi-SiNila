#include <Arduino.h>
#include <Wire.h>

#include "config.h"

#include "wifi_manager.h"

#include "ads_manager.h"

#include "sensor_ultrasonic.h"
#include "sensor_ph.h"
#include "sensor_suhu.h"
#include "sensor_turbidity.h"
#include "sensor_mq135.h"

#include "kontrol_relay.h"

#include "dashboard_web.h"
#include "data_logger.h"

unsigned long lastSensor = 0;

// =====================================
// SETUP
// =====================================

void setup()
{
    Serial.begin(115200);

    // =====================================
    // I2C
    // SDA = 21
    // SCL = 22
    // =====================================

    Wire.begin(21, 22);

    Serial.println();
    Serial.println("START SYSTEM");

    // =====================================
    // WIFI AP
    // =====================================

    mulaiWiFi();

    // =====================================
    // ADS1115
    // SATU KALI SAJA
    // =====================================

    mulaiADS();

    // =====================================
    // SENSOR
    // =====================================

    mulaiUltrasonic();
    mulaiPH();
    mulaiSuhu();
    mulaiTurbidity();
    mulaiMQ135();

    // =====================================
    // RELAY & DASHBOARD
    // =====================================

    mulaiRelay();
    mulaiDashboard();

    Serial.println();
    Serial.println("SMART BIOFLOC READY");
}

// =====================================
// LOOP
// =====================================

void loop()
{
    // web server harus selalu aktif
    handleDashboard();

    unsigned long now =
        millis();

    // update sensor
    if (now - lastSensor >=
        intervalSensor)
    {
        lastSensor =
            now;

        // =====================
        // BACA SENSOR
        // =====================

        bacaUltrasonic();
        bacaPH();
        bacaSuhu();
        bacaTurbidity();
        bacaMQ135();

        // =====================
        // UPDATE SISTEM
        // =====================

        updateRelay();
        updateLogger();

        // =====================
        // SERIAL DEBUG
        // =====================

        Serial.print("Air : ");
        Serial.print(
            ambilTinggiAir(),
            2);
        Serial.print(" cm | ");

        Serial.print("Suhu : ");
        Serial.print(
            ambilSuhu(),
            2);
        Serial.print(" C | ");

        Serial.print("pH : ");
        Serial.print(
            ambilPH(),
            3);
        Serial.print(" | ");

        Serial.print("Volt pH : ");
        Serial.print(
            ambilVoltPH(),
            3);
        Serial.print(" | ");

        Serial.print("NH3 : ");
        Serial.print(
            ambilNH3(),
            3);
        Serial.print(" ppm | ");

        Serial.print("MQ ADC : ");
        Serial.print(
            ambilMQADC());
        Serial.print(" | ");

        Serial.print("Ratio : ");
        Serial.print(
            ambilMQRatio(),
            3);
        Serial.print(" | ");

        Serial.print("Turb ADC : ");
        Serial.print(
            ambilTurbidityADC());
        Serial.print(" | ");

        Serial.print("Turbidity : ");
        Serial.print(
            ambilStatusTurbidity());
        Serial.print(" | ");

        Serial.print("Mode : ");

        if (modeAutoAktif())
        {
            Serial.print(
                "AUTO");
        }
        else
        {
            Serial.print(
                "MANUAL");
        }

        Serial.print(" | Isi : ");

        if (relayIsiAktif())
        {
            Serial.print("ON");
        }
        else
        {
            Serial.print("OFF");
        }

        Serial.print(" | Kuras : ");

        if (relayKurasAktif())
        {
            Serial.println("ON");
        }
        else
        {
            Serial.println("OFF");
        }
    }
}