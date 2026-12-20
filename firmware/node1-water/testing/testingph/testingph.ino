/*
==========================================
ESP32 pH DATA LOGGER
ACCESS POINT + CSV FORMAT
COPY PASTE KE EXCEL
==========================================
*/

#include <WiFi.h>
#include <WebServer.h>

//
// ===== NILAI BOLEH DIUBAH =====
// Nama WiFi ESP32 (Access Point)
//
const char* ssid = "ESP32_pH";

//
// ===== NILAI BOLEH DIUBAH =====
// Password WiFi ESP32
// Minimal 8 karakter
//
const char* password = "12345678";

WebServer server(80);

//
// ===== NILAI BOLEH DIUBAH =====
// GPIO sensor pH
// Ubah jika pin sensor berpindah
//
// Contoh:
// GPIO35 → 35
// GPIO34 → 34
//
#define PH_SENSOR_PIN 35

//
// ===== NILAI BOLEH DIUBAH =====
// Jumlah sampling ADC
//
// 5  = respon lebih cepat
// 10 = stabil (rekomendasi)
// 20 = sangat stabil tapi lebih lambat
//
#define SAMPLE 10

int buffer_arr[SAMPLE];
unsigned long avgval;
int temp;

float ph_act;
float volt;

//
// ===== NILAI BOLEH DIUBAH =====
// KALIBRASI SENSOR pH
//
// V4 = tegangan stabil saat buffer pH 4
// V7 = tegangan stabil saat buffer pH 7
//
// Contoh:
// pH 4 → 0.915
// pH 7 → 0.887
//
// Bagian ini cocok diambil dari database
// tanpa upload ulang firmware
//
float V4 = 0.915;
float V7 = 0.887;


float m;
float b;

String csvData = "time_ms,adc,volt,ph\n";

// ==========================================
void setup() {

  Serial.begin(115200);

  analogReadResolution(12);
  analogSetPinAttenuation(PH_SENSOR_PIN, ADC_11db);

  m = (7.0 - 4.0) / (V7 - V4);
  b = 7.0 - (m * V7);

  WiFi.softAP(ssid, password);

  Serial.println();
  Serial.println("WiFi AP Aktif");

  Serial.print("IP Address : ");
  Serial.println(WiFi.softAPIP());

  server.on("/", []() {

    server.send(200, "text/plain", csvData);

  });

  server.begin();

  Serial.println("Web Server Aktif");
}

// ==========================================
void loop() {

  for (int i = 0; i < SAMPLE; i++) {

    buffer_arr[i] = analogRead(PH_SENSOR_PIN);
    delay(30);
  }

  for (int i = 0; i < SAMPLE - 1; i++) {

    for (int j = i + 1; j < SAMPLE; j++) {

      if (buffer_arr[i] > buffer_arr[j]) {

        temp = buffer_arr[i];
        buffer_arr[i] = buffer_arr[j];
        buffer_arr[j] = temp;
      }
    }
  }

  avgval = 0;

  for (int i = 2; i < 8; i++) {

    avgval += buffer_arr[i];
  }

  float avg = avgval / 6.0;

  volt = avg * 3.3 / 4095.0;

  ph_act = m * volt + b;

  if (ph_act < 0) ph_act = 0;
  if (ph_act > 14) ph_act = 14;

  String row =
    String(millis()) + "," +
    String((int)avg) + "," +
    String(volt, 3) + "," +
    String(ph_act, 2) + "\n";

  csvData += row;

  Serial.print(row);

  server.handleClient();

  delay(1000);
}