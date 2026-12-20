/*
==========================================
ESP32 TURBIDITY LOGGER
ACCESS POINT + CSV
ANTI CRASH
==========================================
*/

#include <WiFi.h>
#include <WebServer.h>

#define TURBIDITY_PIN 32

// ==========================================
// WIFI ACCESS POINT
// ==========================================

const char* ssid = "ESP32_TURBIDITY"; // <<< BOLEH DIUBAH
const char* password = "12345678";   // <<< BOLEH DIUBAH

WebServer server(80);

// ==========================================
// NILAI YANG BOLEH DIUBAH
// ==========================================

// batas air dianggap kotor
const int batasKotor = 2490;   // <<< BOLEH DIUBAH

// batas kembali bersih
const int batasBersih = 2510;  // <<< BOLEH DIUBAH

// jumlah moving average
const int jumlahData = 10;     // <<< BOLEH DIUBAH

// interval pembacaan
unsigned long intervalBaca = 1000; // <<< BOLEH DIUBAH

// maksimum jumlah baris dashboard
const int maxRows = 200; // <<< BOLEH DIUBAH

// ==========================================
// MOVING AVERAGE
// ==========================================

int buffer[jumlahData];

int indexData = 0;

long total = 0;

// ==========================================
// STATUS
// ==========================================

bool kondisiKotor = false;

String dataLog = "";

unsigned long lastMillis = 0;

int jumlahBaris = 0;

// ==========================================
// STATUS AIR
// ==========================================

const char* statusAir(int adc) {

  if (!kondisiKotor &&
      adc < batasKotor) {

    kondisiKotor = true;
  }

  if (kondisiKotor &&
      adc > batasBersih) {

    kondisiKotor = false;
  }

  if (kondisiKotor)
    return "KOTOR";

  return "BERSIH";
}

// ==========================================
// DASHBOARD
// ==========================================

void handleRoot() {

  String html;

  html.reserve(6000);

  html += "<html><head>";

  html +=
  "<meta name='viewport' "
  "content='width=device-width,"
  "initial-scale=1'>";

  html +=
  "<meta http-equiv='refresh' "
  "content='2'>";

  html +=
  "<title>Turbidity Logger</title>";

  html +=
  "<style>"
  "body{font-family:monospace;"
  "padding:20px;"
  "background:#f2f2f2;}"
  "textarea{width:100%;"
  "height:500px;"
  "font-size:14px;}"
  "</style>";

  html += "</head><body>";

  html +=
  "<h2>TURBIDITY LOGGER</h2>";

  html += "<textarea>";

  html +=
  "time_ms,adc,volt,status\n";

  html += dataLog;

  html += "</textarea>";

  html += "</body></html>";

  server.send(
    200,
    "text/html",
    html
  );
}

// ==========================================
// SETUP
// ==========================================

void setup() {

  Serial.begin(115200);

  delay(1000);

  Serial.println();
  Serial.println("BOOTING...");

  // ADC
  analogSetPinAttenuation(
    TURBIDITY_PIN,
    ADC_11db
  );

  analogReadResolution(12);

  // isi buffer awal
  for (int i = 0;
       i < jumlahData;
       i++) {

    buffer[i] =
      analogRead(
        TURBIDITY_PIN
      );

    total += buffer[i];

    delay(10);
  }

  // start access point
  WiFi.mode(WIFI_AP);

  bool statusAP =
    WiFi.softAP(
      ssid,
      password
    );

  if (statusAP) {

    Serial.println(
      "ACCESS POINT ACTIVE"
    );

    Serial.print(
      "SSID : "
    );

    Serial.println(ssid);

    Serial.print(
      "IP : "
    );

    Serial.println(
      WiFi.softAPIP()
    );
  }

  else {

    Serial.println(
      "FAILED START AP"
    );
  }

  // webserver
  server.on(
    "/",
    handleRoot
  );

  server.begin();

  Serial.println(
    "WEB SERVER STARTED"
  );
}

// ==========================================
// LOOP
// ==========================================

void loop() {

  server.handleClient();

  if (millis() -
      lastMillis >=
      intervalBaca) {

    lastMillis =
      millis();

    // baca sensor
    int adcBaru =
      analogRead(
        TURBIDITY_PIN
      );

    total -=
      buffer[indexData];

    buffer[indexData] =
      adcBaru;

    total += adcBaru;

    indexData++;

    if (indexData >=
        jumlahData)

      indexData = 0;

    int adc =
      total /
      jumlahData;

    float voltage =
      adc *
      (3.3 / 4095.0);

    const char* status =
      statusAir(adc);

    // format csv
    String row = "";

    row +=
      String(millis());

    row += ",";

    row +=
      String(adc);

    row += ",";

    row +=
      String(
        voltage,
        3
      );

    row += ",";

    row += status;

    row += "\n";

    dataLog += row;

    jumlahBaris++;

    // batasi memory
    if (jumlahBaris >
        maxRows) {

      dataLog = "";

      jumlahBaris = 0;
    }

    Serial.print(row);
  }
}