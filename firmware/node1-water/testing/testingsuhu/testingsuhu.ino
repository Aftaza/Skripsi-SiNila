/*
=========================================================
ESP32 DS18B20 DATA LOGGER
BIOFLOK IKAN NILA
ACCESS POINT + CSV FORMAT
KHUSUS AMBIL DATA EXCEL
=========================================================

FITUR:
- Sensor suhu DS18B20
- ESP32 sebagai Access Point
- Monitoring realtime via browser
- Format CSV siap copy-paste Excel
- Moving Average Filter
- Validasi error sensor
- Tanpa internet

CARA AKSES:
1. Hubungkan HP/Laptop ke WiFi ESP32
2. Buka browser
3. Akses IP:
   192.168.4.1
4. Copy semua data
5. Paste ke Excel

FORMAT DATA:
time_ms,suhu_asli,suhu_avg
2045,30.12,30.12
4048,30.15,30.13
=========================================================
*/

#include <WiFi.h>
#include <WebServer.h>

#include <OneWire.h>
#include <DallasTemperature.h>

// =========================================================
// PIN SENSOR DS18B20
// =========================================================
// BOLEH DIUBAH
// Sesuaikan dengan pin DATA DS18B20
// Contoh:
// GPIO 4, 5, 18, 19, 21, dll
// =========================================================
#define ONE_WIRE_BUS 4

// =========================================================
// WIFI ACCESS POINT
// =========================================================
// BOLEH DIUBAH
// Ganti nama WiFi dan password sesuai kebutuhan
// Password minimal 8 karakter
// =========================================================
const char* ssid = "ESP32_SUHU";
const char* password = "12345678";

// =========================================================
// WEB SERVER PORT
// =========================================================
// TIDAK PERLU DIUBAH
// Default HTTP menggunakan port 80
// =========================================================
WebServer server(80);

// =========================================================
// INISIALISASI SENSOR DS18B20
// =========================================================
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);

// =========================================================
// MOVING AVERAGE FILTER
// =========================================================
// BOLEH DIUBAH
//
// Fungsi:
// Menstabilkan data suhu agar tidak noise
//
// Rekomendasi:
// 3  = respon cepat
// 5  = ideal untuk bioflok
// 10 = sangat halus tapi lambat
// =========================================================
#define JUMLAH_DATA 5

float dataSuhu[JUMLAH_DATA];

int indexData = 0;
bool dataPenuh = false;

// =========================================================
// INTERVAL PEMBACAAN SENSOR (ms)
// =========================================================
// BOLEH DIUBAH
//
// 1000 = 1 detik
// 2000 = 2 detik (rekomendasi)
// 5000 = 5 detik
// =========================================================
unsigned long intervalBaca = 2000;

// =========================================================
// BATAS VALIDASI SUHU
// =========================================================
// BOLEH DIUBAH
//
// Digunakan untuk membuang data error
// Sesuaikan jika penelitian berbeda
// =========================================================
float suhuMinimum = -20.0;
float suhuMaximum = 60.0;

// =========================================================
// LIMIT BUFFER CSV
// =========================================================
// BOLEH DIUBAH
//
// Fungsi:
// Mencegah RAM ESP32 penuh
//
// Semakin besar:
// - data lebih banyak tersimpan
// - RAM lebih besar digunakan
// =========================================================
int limitBuffer = 50000;

// =========================================================
// VARIABEL SENSOR
// =========================================================
float suhuRaw = 0;
float suhuAvg = 0;

// =========================================================
// TIMER NON BLOCKING
// =========================================================
unsigned long previousMillis = 0;

// =========================================================
// HEADER CSV
// =========================================================
// TIDAK DISARANKAN DIUBAH
// Agar format Excel tetap rapi
// =========================================================
String csvData =
"time_ms,suhu_asli,suhu_avg\n";

// =========================================================
// FUNGSI MOVING AVERAGE
// =========================================================
float movingAverage(float nilaiBaru) {

  dataSuhu[indexData] = nilaiBaru;

  indexData++;

  if (indexData >= JUMLAH_DATA) {

    indexData = 0;
    dataPenuh = true;
  }

  int jumlahHitung;

  if (dataPenuh) {

    jumlahHitung = JUMLAH_DATA;

  } else {

    jumlahHitung = indexData;
  }

  float total = 0;

  for (int i = 0; i < jumlahHitung; i++) {

    total += dataSuhu[i];
  }

  return total / jumlahHitung;
}

// =========================================================
// SETUP
// =========================================================
void setup() {

  Serial.begin(115200);

  // =======================================================
  // INISIALISASI SENSOR
  // =======================================================
  sensors.begin();

  // =======================================================
  // MEMBUAT ACCESS POINT ESP32
  // =======================================================
  WiFi.softAP(ssid, password);

  Serial.println();
  Serial.println("=================================");
  Serial.println("DS18B20 BIOFLOK LOGGER");
  Serial.println("=================================");

  Serial.print("SSID       : ");
  Serial.println(ssid);

  Serial.print("PASSWORD   : ");
  Serial.println(password);

  Serial.print("IP ADDRESS : ");
  Serial.println(WiFi.softAPIP());

  // =======================================================
  // WEB SERVER
  // =======================================================
  server.on("/", []() {

    server.send(
      200,
      "text/plain",
      csvData
    );
  });

  server.begin();

  Serial.println("WEB SERVER AKTIF");
}

// =========================================================
// LOOP
// =========================================================
void loop() {

  // =======================================================
  // HANDLE CLIENT WEB
  // =======================================================
  server.handleClient();

  // =======================================================
  // TIMER PEMBACAAN SENSOR
  // =======================================================
  unsigned long currentMillis = millis();

  if (currentMillis - previousMillis >= intervalBaca) {

    previousMillis = currentMillis;

    // =====================================================
    // BACA SENSOR SUHU
    // =====================================================
    sensors.requestTemperatures();

    suhuRaw =
    sensors.getTempCByIndex(0);

    // =====================================================
    // VALIDASI ERROR SENSOR
    // =====================================================
    if (suhuRaw ==
        DEVICE_DISCONNECTED_C ||
        suhuRaw == 85.0 ||
        suhuRaw < suhuMinimum ||
        suhuRaw > suhuMaximum) {

      Serial.println("ERROR SENSOR");

      return;
    }

    // =====================================================
    // MOVING AVERAGE
    // =====================================================
    suhuAvg =
    movingAverage(suhuRaw);

    // =====================================================
    // SERIAL MONITOR
    // =====================================================
    Serial.print("Time(ms): ");
    Serial.print(millis());

    Serial.print(" | Raw: ");
    Serial.print(suhuRaw, 2);

    Serial.print(" C | Avg: ");
    Serial.print(suhuAvg, 2);

    Serial.println(" C");

    // =====================================================
    // FORMAT CSV
    // =====================================================
    csvData +=
      String(millis()) + "," +
      String(suhuRaw, 2) + "," +
      String(suhuAvg, 2) + "\n";

    // =====================================================
    // LIMIT BUFFER
    // =====================================================
    if (csvData.length() > limitBuffer) {

      csvData =
      "time_ms,suhu_asli,suhu_avg\n";
    }
  }
}