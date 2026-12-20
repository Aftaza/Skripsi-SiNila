#include <WebServer.h>
#include <Arduino.h>
#include "dashboard_web.h"

#include "sensor_ultrasonic.h"
#include "sensor_ph.h"
#include "sensor_suhu.h"
#include "sensor_turbidity.h"
#include "sensor_mq135.h"

#include "kontrol_relay.h"
#include "data_logger.h"

WebServer server(80);

// =====================================
// HTML
// =====================================

String dashboardHTML() {

  String html = R"rawliteral(

<!DOCTYPE html>
<html>

<head>

<meta name="viewport"
content="width=device-width, initial-scale=1">

<meta http-equiv="refresh"
content="2">

<title>SMART BIOFLOC</title>

<style>

body{
font-family:Arial;
background:#f2f2f2;
margin:0;
padding:20px;
}

.container{
max-width:700px;
margin:auto;
}

.card{
background:white;
padding:20px;
margin-bottom:20px;
border-radius:20px;
box-shadow:0 0 15px rgba(0,0,0,0.15);
}

h1,h2{
margin:0 0 15px 0;
}

.sensor{
font-size:18px;
margin:8px 0;
}

button{
width:160px;
height:50px;
border:none;
border-radius:15px;
font-size:16px;
cursor:pointer;
margin:5px;
}

.auto{
background:#4CAF50;
color:white;
}

.manual{
background:#FF9800;
color:white;
}

.on{
background:#2196F3;
color:white;
}

.off{
background:#F44336;
color:white;
}

.csv{
background:#673AB7;
color:white;
}

</style>

</head>

<body>

<div class='container'>

<div class='card'>

<h1>SMART BIOFLOC</h1>

)rawliteral";

  // ==========================
  // SENSOR
  // ==========================

  html += "<div class='sensor'>Tinggi Air : <b>";
  html += String(ambilTinggiAir(), 1);
  html += " cm</b></div>";

  html += "<div class='sensor'>Suhu : <b>";
  html += String(ambilSuhu(), 2);
  html += " °C</b></div>";

  html += "<div class='sensor'>pH : <b>";
  html += String(ambilPH(), 2);
  html += "</b></div>";

  html += "<div class='sensor'>Volt pH : <b>";
  html += String(ambilVoltPH(), 3);
  html += " V</b></div>";

  html += "<div class='sensor'>NH3 : <b>";
  html += String(ambilNH3(), 2);
  html += " ppm</b></div>";

  html += "<div class='sensor'>MQ Ratio : <b>";
  html += String(ambilMQRatio(), 3);
  html += "</b></div>";

  html += "<div class='sensor'>Turbidity : <b>";
  html += String(ambilTurbidityADC());
  html += "</b></div>";

  html += "<div class='sensor'>Status Air : <b>";
  html += ambilStatusTurbidity();
  html += "</b></div>";

  html += "<div class='sensor'>Status NH3 : <b>";
  html += ambilStatusNH3();
  html += "</b></div>";

  // ==========================
  // STATUS
  // ==========================

  html += "<hr>";

  html += "<div class='sensor'>Mode : <b>";

  if (modeAutoAktif())
    html += "AUTO";
  else
    html += "MANUAL";

  html += "</b></div>";

  html += "<div class='sensor'>Relay Isi : <b>";

  if (relayIsiAktif())
    html += "ON";
  else
    html += "OFF";

  html += "</b></div>";

  html += "<div class='sensor'>Relay Kuras : <b>";

  if (relayKurasAktif())
    html += "ON";
  else
    html += "OFF";

  html += "</b></div>";

  html += "</div>";

  // ==========================
  // CONTROL
  // ==========================

  html += R"rawliteral(

<div class='card'>

<h2>Kontrol</h2>

<a href='/auto'>
<button class='auto'>
AUTO
</button>
</a>

<a href='/manual'>
<button class='manual'>
MANUAL
</button>
</a>

<br>

<a href='/isiON'>
<button class='on'>
ISI ON
</button>
</a>

<a href='/isiOFF'>
<button class='off'>
ISI OFF
</button>
</a>

<br>

<a href='/kurasON'>
<button class='on'>
KURAS ON
</button>
</a>

<a href='/kurasOFF'>
<button class='off'>
KURAS OFF
</button>
</a>

<br><br>

<a href='/csv'>
<button class='csv'>
DOWNLOAD CSV
</button>
</a>

</div>
</div>

</body>
</html>

)rawliteral";

  return html;
}

// =====================================
// ROUTE
// =====================================

void handleRoot() {

  server.send(
    200,
    "text/html",
    dashboardHTML()
  );
}

void handleCSV() {

  server.send(
    200,
    "text/plain",
    ambilCSV()
  );
}

void autoMode() {

  setModeAuto();
  server.sendHeader("Location", "/");
  server.send(303);
}

void manualMode() {

  setModeManual();
  server.sendHeader("Location", "/");
  server.send(303);
}

void isiON() {

  relayIsiON();
  server.sendHeader("Location", "/");
  server.send(303);
}

void isiOFF() {

  relayIsiOFF();
  server.sendHeader("Location", "/");
  server.send(303);
}

void kurasON() {

  relayKurasON();
  server.sendHeader("Location", "/");
  server.send(303);
}

void kurasOFF() {

  relayKurasOFF();
  server.sendHeader("Location", "/");
  server.send(303);
}

// =====================================
// MULAI DASHBOARD
// =====================================

void mulaiDashboard() {

  server.on("/", handleRoot);

  server.on("/auto", autoMode);
  server.on("/manual", manualMode);

  server.on("/isiON", isiON);
  server.on("/isiOFF", isiOFF);

  server.on("/kurasON", kurasON);
  server.on("/kurasOFF", kurasOFF);

  server.on("/csv", handleCSV);

  server.begin();
}

// =====================================
// HANDLE SERVER
// =====================================

void handleDashboard() {

  server.handleClient();
}