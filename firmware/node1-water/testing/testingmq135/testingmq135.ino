#include <WiFi.h>
#include <WebServer.h>

/*
=========================================
ESP32 MQ135 NH3 MONITORING
ACCESS POINT + CSV DASHBOARD
OUTPUT:
- BERSIH
- TINGGI
=========================================
*/

WebServer server(80);

// =========================================
// WIFI ACCESS POINT
// =========================================

// BOLEH DIUBAH
// Nama WiFi ESP32
const char* ssid = "ESP32_MQ135";

// BOLEH DIUBAH
// Password WiFi ESP32
const char* password = "12345678";


// =========================================
// PIN SENSOR
// =========================================

// BOLEH DIUBAH
// Pin analog MQ135
#define MQ135_PIN 34


// =========================================
// KONFIGURASI MQ135
// =========================================

// BOLEH DIUBAH
// Nilai resistor RL modul MQ135
// Umumnya = 10K
#define RL 10.0

// JANGAN DIUBAH
// ADC ESP32 12-bit
#define ADC_MAX 4095.0

// BOLEH DIUBAH
// Tegangan referensi ADC
// ESP32 normal = 3.3V
#define VREF 3.3


// =========================================
// HASIL KALIBRASI MQ135
// =========================================

// BOLEH DIUBAH
// Isi dengan rata-rata hasil kalibrasi R0
float R0 = 93.0;


// =========================================
// FILTER ADC
// =========================================

// BOLEH DIUBAH
// Semakin besar semakin stabil
// Tetapi respon sensor lebih lambat
#define SAMPLE_ADC 10


// =========================================
// MOVING AVERAGE NH3
// =========================================

// BOLEH DIUBAH
// 10 = respon cepat
// 20–30 = lebih stabil
#define MOVING_WINDOW 10


// =========================================
// REGRESI LINIER
// HASIL DARI EXCEL
// y = ax + b
// =========================================

// BOLEH DIUBAH
// Slope regresi hasil Excel
float regression_a = -1.5087;

// BOLEH DIUBAH
// Konstanta regresi hasil Excel
float regression_b = 4.5293;


// =========================================
// STATUS AIR
// =========================================

// BOLEH DIUBAH
// < 0.15 ppm = BERSIH
// >= 0.15 ppm = TINGGI
float batas_nh3 = 0.15;


// =========================================
// INTERVAL PEMBACAAN
// =========================================

// BOLEH DIUBAH
// 1000 = 1 detik
int delaySensor = 1000;


// =========================================
// BUFFER ADC
// =========================================
int adcBuffer[SAMPLE_ADC];
int temp;


// =========================================
// BUFFER MOVING AVERAGE
// =========================================
float nh3Window[MOVING_WINDOW];

int windowIndex = 0;
bool windowFilled = false;


// =========================================
// VARIABEL MQ135
// =========================================

// ADC mentah
float adcAvg;

// Tegangan sensor
float voltage;

// Resistansi MQ135
float rs;

// Ratio MQ135
float ratio;

// NH3 sebelum smoothing
float nh3Raw;

// NH3 setelah smoothing
float nh3Avg;

// Status kualitas air
String statusGas;


// =========================================
// BUFFER CSV
// =========================================
String csvData =
"time_ms,adc,volt,rs,ratio,nh3,status\n";


// =========================================
// HITUNG RS MQ135
// =========================================
float getRS(float volt) {

  // Hindari pembagian nol
  if (volt <= 0.01) {

    volt = 0.01;
  }

  float rsValue =
    ((VREF - volt) /
    volt) * RL;

  return rsValue;
}


// =========================================
// MOVING AVERAGE NH3
// =========================================
float getMovingAverage(float value) {

  nh3Window[windowIndex] = value;

  windowIndex++;

  if (windowIndex >= MOVING_WINDOW) {

    windowIndex = 0;

    windowFilled = true;
  }

  int count;

  if (windowFilled) {

    count = MOVING_WINDOW;
  }
  else {

    count = windowIndex;
  }

  float total = 0;

  for (int i = 0; i < count; i++) {

    total += nh3Window[i];
  }

  return total / count;
}


// =========================================
// SETUP
// =========================================
void setup() {

  Serial.begin(115200);

  // ADC ESP32
  analogReadResolution(12);

  analogSetPinAttenuation(
    MQ135_PIN,
    ADC_11db
  );

  // WIFI ACCESS POINT
  WiFi.softAP(
    ssid,
    password
  );

  Serial.println();
  Serial.println(
    "================================="
  );

  Serial.println(
    "ESP32 MQ135 NH3 MONITOR"
  );

  Serial.println(
    "================================="
  );

  Serial.print(
    "SSID : "
  );

  Serial.println(
    ssid
  );

  Serial.print(
    "IP   : "
  );

  Serial.println(
    WiFi.softAPIP()
  );

  // =========================================
  // WEB SERVER
  // =========================================
  server.on("/", []() {

    server.send(
      200,
      "text/plain",
      csvData
    );
  });

  server.begin();

  Serial.println(
    "WEB SERVER AKTIF"
  );
}


// =========================================
// LOOP
// =========================================
void loop() {

  // =========================================
  // BACA ADC MQ135
  // =========================================
  for (int i = 0;
       i < SAMPLE_ADC;
       i++) {

    adcBuffer[i] =
      analogRead(
        MQ135_PIN
      );

    delay(20);
  }

  // =========================================
  // SORTING FILTER NOISE
  // =========================================
  for (int i = 0;
       i < SAMPLE_ADC - 1;
       i++) {

    for (int j = i + 1;
         j < SAMPLE_ADC;
         j++) {

      if (adcBuffer[i] >
          adcBuffer[j]) {

        temp =
          adcBuffer[i];

        adcBuffer[i] =
          adcBuffer[j];

        adcBuffer[j] =
          temp;
      }
    }
  }

  // =========================================
  // AMBIL NILAI TENGAH
  // =========================================
  long total = 0;

  for (int i = 2;
       i < 8;
       i++) {

    total +=
      adcBuffer[i];
  }

  adcAvg =
    total / 6.0;

  // =========================================
  // KONVERSI VOLT
  // =========================================
  voltage =
    adcAvg *
    VREF /
    ADC_MAX;

  // =========================================
  // HITUNG RS
  // =========================================
  rs =
    getRS(
      voltage
    );

  // =========================================
  // HITUNG RATIO MQ135
  // =========================================
  ratio =
    rs / R0;

  // =========================================
  // ESTIMASI NH3
  // HASIL REGRESI EXCEL
  // =========================================
  nh3Raw =
    (regression_a *
     ratio)
    +
    regression_b;

  // Hindari negatif
  if (nh3Raw < 0) {

    nh3Raw = 0;
  }

  // =========================================
  // MOVING AVERAGE NH3
  // =========================================
  nh3Avg =
    getMovingAverage(
      nh3Raw
    );

  // =========================================
  // STATUS AIR
  // =========================================
  if (nh3Avg <
      batas_nh3) {

    statusGas =
      "BERSIH";
  }
  else {

    statusGas =
      "TINGGI";
  }

  // =========================================
  // FORMAT CSV
  // =========================================
  String row =
    String(millis()) + "," +
    String((int)adcAvg) + "," +
    String(voltage, 3) + "," +
    String(rs, 2) + "," +
    String(ratio, 2) + "," +
    String(nh3Avg, 2) + "," +
    statusGas + "\n";

  // =========================================
  // SIMPAN DATA CSV
  // =========================================
  csvData += row;

  // =========================================
  // SERIAL MONITOR
  // =========================================
  Serial.print(row);

  // =========================================
  // HANDLE CLIENT
  // =========================================
  server.handleClient();

  // =========================================
  // DELAY PEMBACAAN
  // =========================================
  delay(delaySensor);
}