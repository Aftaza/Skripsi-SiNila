/*
==================================================
SMART BIOFLOC SYSTEM
ESP32 + HY-SRF05 + WEB DASHBOARD
TANPA LCD I2C
==================================================
*/

#include <WiFi.h>
#include <WebServer.h>

// ==================================================
// WIFI ACCESS POINT
// BOLEH DIUBAH
// ==================================================
const char* ssid = "SMART_BIOFLOC";
const char* password = "12345678";

WebServer server(80);

// ==================================================
// PIN SENSOR HY-SRF05
// BOLEH DIUBAH
// ==================================================
const int trigPin = 18;
const int echoPin = 19;

// ==================================================
// PIN RELAY SOLENOID
// BOLEH DIUBAH
// ==================================================
const int relayIsi   = 27;
const int relayKuras = 14;

// ==================================================
// PARAMETER KETINGGIAN AIR
// BOLEH DIUBAH
// ==================================================

// tinggi sensor ke dasar kolam (cm)
float tinggi_sensor = 110.0;

// batas minimum air untuk stop kuras
float batas_bawah = 55.0;

// batas maksimum air untuk stop isi
float batas_atas = 71.0;

// ==================================================
// FILTER SENSOR
// BOLEH DIUBAH
// ==================================================

// smoothing filter
// lebih besar = stabil
// lebih kecil = responsif
float smoothing = 0.25;

// timeout ultrasonic (microsecond)
unsigned long timeoutSensor = 70000;

// refresh dashboard (ms)
int refreshDashboard = 2000;

// ==================================================
// PARAMETER SENSOR
// JANGAN DIUBAH
// ==================================================
float SOUND_SPEED = 0.0343;

// ==================================================
// VARIABLE GLOBAL
// JANGAN DIUBAH
// ==================================================
float filteredDistance = tinggi_sensor;
float tinggi_air = 0.0;

bool autoMode = false;

bool autoIsiAktif = false;
bool autoKurasAktif = false;

// ==================================================
// SENSOR HY-SRF05
// ==================================================
float bacaJarak() {

  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);

  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);

  digitalWrite(trigPin, LOW);

  long duration =
  pulseIn(echoPin,
          HIGH,
          timeoutSensor);

  if (duration == 0) {
    return tinggi_sensor;
  }

  float distance =
  duration *
  SOUND_SPEED / 2.0;

  return distance;
}

// ==================================================
// MEDIAN FILTER
// ==================================================
float bacaJarakMedian() {

  float data[5];
  int valid = 0;

  for (int i = 0; i < 5; i++) {

    float d =
    bacaJarak();

    if (d > 2 &&
        d < tinggi_sensor) {

      data[valid] = d;
      valid++;
    }

    delay(20);
  }

  if (valid == 0) {
    return tinggi_sensor;
  }

  for (int i = 0;
       i < valid - 1;
       i++) {

    for (int j = i + 1;
         j < valid;
         j++) {

      if (data[j] <
          data[i]) {

        float temp =
        data[i];

        data[i] =
        data[j];

        data[j] =
        temp;
      }
    }
  }

  return data[valid / 2];
}

// ==================================================
// DASHBOARD WEB
// ==================================================
String dashboard() {

  String mode =
  autoMode ?
  "AUTO" :
  "MANUAL";

  String statusIsi =
  digitalRead(relayIsi)
  == LOW ?
  "ON" :
  "OFF";

  String statusKuras =
  digitalRead(relayKuras)
  == LOW ?
  "ON" :
  "OFF";

  String html =
  R"rawliteral(

<!DOCTYPE html>
<html>

<head>

<meta name="viewport"
content="width=device-width,
initial-scale=1">

<title>SMART BIOFLOC</title>

<style>

body{
font-family:Arial;
background:#f2f2f2;
padding:20px;
text-align:center;
}

.card{
background:white;
max-width:450px;
margin:auto;
padding:25px;
border-radius:20px;
box-shadow:0 0 15px
rgba(0,0,0,0.2);
}

button{
width:180px;
height:55px;
font-size:18px;
border:none;
border-radius:15px;
margin:8px;
cursor:pointer;
color:white;
}

.green{
background:#4CAF50;
}

.red{
background:#f44336;
}

.blue{
background:#2196F3;
}

</style>
</head>

<body>

<div class="card">

<h1>
SMART BIOFLOC
</h1>

<h2>
Mode : )rawliteral";

  html += mode;

  html += R"rawliteral(
</h2>

<h3>
Tinggi Air :
)rawliteral";

  html +=
  String(
  tinggi_air,1);

  html +=
  R"rawliteral(
cm
</h3>

<h3>
Status Isi :
)rawliteral";

  html += statusIsi;

  html +=
  R"rawliteral(
</h3>

<h3>
Status Kuras :
)rawliteral";

  html += statusKuras;

  html +=
  R"rawliteral(
</h3>

<a href="/auto">
<button class="blue">
AUTO MODE
</button>
</a>

<a href="/manual">
<button class="blue">
MANUAL MODE
</button>
</a>

<br>

<a href="/isiON">
<button class="green">
ISI ON
</button>
</a>

<a href="/isiOFF">
<button class="red">
ISI OFF
</button>
</a>

<br>

<a href="/kurasON">
<button class="green">
KURAS ON
</button>
</a>

<a href="/kurasOFF">
<button class="red">
KURAS OFF
</button>
</a>

</div>

<script>

setTimeout(function(){
location.reload();
},)rawliteral";

  html +=
  String(refreshDashboard);

  html +=
  R"rawliteral(
);

</script>

</body>
</html>

)rawliteral";

  return html;
}

// ==================================================
// ROOT DASHBOARD
// ==================================================
void handleRoot() {

  server.send(
  200,
  "text/html",
  dashboard());
}

// ==================================================
// AUTO MODE
// ==================================================
void setAuto() {

  autoMode = true;

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// MANUAL MODE
// ==================================================
void setManual() {

  autoMode = false;

  autoIsiAktif = false;
  autoKurasAktif = false;

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// ISI ON
// ==================================================
void isiON() {

  if (autoMode) {

    autoIsiAktif = true;
    autoKurasAktif = false;

    digitalWrite(
    relayIsi,
    LOW);

    digitalWrite(
    relayKuras,
    HIGH);
  }

  else {

    digitalWrite(
    relayIsi,
    LOW);
  }

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// ISI OFF
// ==================================================
void isiOFF() {

  autoIsiAktif =
  false;

  digitalWrite(
  relayIsi,
  HIGH);

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// KURAS ON
// ==================================================
void kurasON() {

  if (autoMode) {

    autoKurasAktif =
    true;

    autoIsiAktif =
    false;

    digitalWrite(
    relayKuras,
    LOW);

    digitalWrite(
    relayIsi,
    HIGH);
  }

  else {

    digitalWrite(
    relayKuras,
    LOW);
  }

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// KURAS OFF
// ==================================================
void kurasOFF() {

  autoKurasAktif =
  false;

  digitalWrite(
  relayKuras,
  HIGH);

  server.sendHeader(
  "Location","/");

  server.send(303);
}

// ==================================================
// SETUP
// ==================================================
void setup() {

  Serial.begin(115200);

  pinMode(
  trigPin,
  OUTPUT);

  pinMode(
  echoPin,
  INPUT);

  pinMode(
  relayIsi,
  OUTPUT);

  pinMode(
  relayKuras,
  OUTPUT);

  // relay active LOW
  digitalWrite(
  relayIsi,
  HIGH);

  digitalWrite(
  relayKuras,
  HIGH);

  WiFi.softAP(
  ssid,
  password);

  Serial.println();
  Serial.print(
  "IP Address : ");

  Serial.println(
  WiFi.softAPIP());

  server.on(
  "/",
  handleRoot);

  server.on(
  "/auto",
  setAuto);

  server.on(
  "/manual",
  setManual);

  server.on(
  "/isiON",
  isiON);

  server.on(
  "/isiOFF",
  isiOFF);

  server.on(
  "/kurasON",
  kurasON);

  server.on(
  "/kurasOFF",
  kurasOFF);

  server.begin();
}

// ==================================================
// LOOP
// ==================================================
void loop() {

  server.handleClient();

  float distance =
  bacaJarakMedian();

  filteredDistance =
  ((1.0 -
  smoothing)
  *
  filteredDistance)
  +
  (smoothing *
  distance);

  tinggi_air =
  tinggi_sensor -
  filteredDistance;

  if (tinggi_air < 0) {
    tinggi_air = 0;
  }

  // AUTO ISI
  if (autoIsiAktif) {

    if (tinggi_air >=
        batas_atas) {

      digitalWrite(
      relayIsi,
      HIGH);

      autoIsiAktif =
      false;
    }
  }

  // AUTO KURAS
  if (autoKurasAktif) {

    if (tinggi_air <=
        batas_bawah) {

      digitalWrite(
      relayKuras,
      HIGH);

      autoKurasAktif =
      false;
    }
  }

  Serial.print(
  "Tinggi Air : ");

  Serial.print(
  tinggi_air);

  Serial.print(
  " cm | Mode : ");

  Serial.print(
  autoMode ?
  "AUTO" :
  "MANUAL");

  Serial.print(
  " | Isi : ");

  Serial.print(
  digitalRead(
  relayIsi)
  == LOW ?
  "ON" :
  "OFF");

  Serial.print(
  " | Kuras : ");

  Serial.println(
  digitalRead(
  relayKuras)
  == LOW ?
  "ON" :
  "OFF");

  delay(200);
}