#include <WiFi.h>

#include "wifi_manager.h"
#include "config.h"

void mulaiWiFi() {

  WiFi.mode(WIFI_AP);
  WiFi.softAP(ssid, password);

  Serial.println();
  Serial.println("===== SMART BIOFLOC =====");

  Serial.print("SSID : ");
  Serial.println(ssid);

  Serial.print("IP Dashboard : http://");
  Serial.println(WiFi.softAPIP());

  Serial.println("=========================");
}