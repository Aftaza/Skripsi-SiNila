#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <esp_task_wdt.h>
#include "esp_camera.h"
#include "config.h"
#include "camera.h"

static WiFiClient   wifiClient;
static PubSubClient mqtt(wifiClient);
static volatile bool g_snapshotRequested = false;
static char g_sessionId[32] = {0};
static volatile bool g_irLedEnabled = false;  // dikendalikan frontend via TOPIC_CV_CONTROL

// Telemetry cache from Node 1
static float g_node1_ph = -1.0f;
static float g_node1_temp = -1.0f;
static portMUX_TYPE g_telemetryMux = portMUX_INITIALIZER_UNLOCKED;

// Membedakan initial connect vs reconnect di wifi_connect().
// WiFi.disconnect() sebelum begin() hanya boleh dilakukan saat reconnect,
// bukan saat boot pertama (arduino-esp32 issue #2501).
static bool g_wifiEverConnected = false;

// ---------------------------------------------------------------------------
// MQTT callback
// ---------------------------------------------------------------------------
static void on_mqtt_message(char* topic, byte* payload, unsigned int len) {
  if (strcmp(topic, TOPIC_SNAPSHOT_CMD) == 0) {
    StaticJsonDocument<128> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      const char* sid = doc["session_id"] | "";
      strncpy(g_sessionId, sid, sizeof(g_sessionId) - 1);
      g_sessionId[sizeof(g_sessionId) - 1] = '\0';
    } else {
      g_sessionId[0] = '\0';
    }
    g_snapshotRequested = true;
    Serial.println("[MQTT] Snapshot command received");
  }
  else if (strcmp(topic, TOPIC_CV_CONTROL) == 0) {
    StaticJsonDocument<64> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      g_irLedEnabled = doc["ir_led_enabled"] | false;
      Serial.printf("[MQTT] IR LED: %s\n", g_irLedEnabled ? "ENABLED" : "DISABLED");
    }
  }
  else if (strcmp(topic, TOPIC_NODE1_TEL) == 0) {
    StaticJsonDocument<512> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      portENTER_CRITICAL(&g_telemetryMux);
      g_node1_ph = doc["ph_value"] | -1.0f;
      g_node1_temp = doc["temperature_value"] | -1.0f;
      portEXIT_CRITICAL(&g_telemetryMux);
    }
  }
}

static void wifi_connect() {
  if (WiFi.status() == WL_CONNECTED) return;
  // disconnect() sebelum begin() HANYA untuk reconnect, bukan initial boot.
  // Setelah WiFi.mode(WIFI_STA), status adalah WL_DISCONNECTED (6) — bukan
  // WL_IDLE_STATUS (0). Memanggil disconnect() di sini akan membuat begin()
  // berlomba dengan state machine IDF yang belum settle, menyebabkan koneksi
  // gagal (arduino-esp32 issue #2501, PR #6359).
  if (g_wifiEverConnected) {
    WiFi.disconnect(false);
    delay(200);
  }
  Serial.print("[WiFi] Connecting");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) {
    delay(500); Serial.print(".");
    esp_task_wdt_reset();
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    g_wifiEverConnected = true;
    Serial.printf("[WiFi] Connected: %s\n", WiFi.localIP().toString().c_str());
  }
}

static void mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;
  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setCallback(on_mqtt_message);
  mqtt.setBufferSize(1024);
  String cid = String("sinila-data-") + NODE_ID + "-" + String(millis());
  if (mqtt.connect(cid.c_str(), nullptr, nullptr, TOPIC_STATUS, 1, true, "offline")) {
    mqtt.publish(TOPIC_STATUS, "online", true);
    mqtt.subscribe(TOPIC_SNAPSHOT_CMD, 1);
    mqtt.subscribe(TOPIC_NODE1_TEL, 1);
    mqtt.subscribe(TOPIC_CV_CONTROL, 1);
    Serial.println("[MQTT] Connected & Subscribed");
  } else {
    Serial.printf("[MQTT] Failed rc=%d\n", mqtt.state());
  }
}

static bool upload_snapshot(camera_fb_t* fb, const char* session_id, float ph, float temp, bool irLedOn) {
  HTTPClient http;
  char url[128];
  snprintf(url, sizeof(url), "http://%s:%d%s", BACKEND_HOST, BACKEND_PORT, SNAPSHOT_UPLOAD_PATH);
  http.begin(url);

  const char* boundary = "----ESP32Boundary";
  char contentType[64];
  snprintf(contentType, sizeof(contentType), "multipart/form-data; boundary=%s", boundary);
  http.addHeader("Content-Type", contentType);

  String body = "";
  // node_id
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"node_id\"\r\n\r\n";
  body += NODE_ID; body += "\r\n";
  // mode — DAY jika tanpa IR LED, NIGHT jika IR LED aktif
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"mode\"\r\n\r\n";
  body += irLedOn ? "NIGHT\r\n" : "DAY\r\n";
  // trigger
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"trigger\"\r\n\r\n";
  body += "manual\r\n";
  // session_id
  if (session_id && strlen(session_id) > 0) {
    body += "--"; body += boundary; body += "\r\n";
    body += "Content-Disposition: form-data; name=\"session_id\"\r\n\r\n";
    body += session_id; body += "\r\n";
  }
  // ph_value
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"ph_value\"\r\n\r\n";
  body += String(ph); body += "\r\n";
  // temperature_value
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"temperature_value\"\r\n\r\n";
  body += String(temp); body += "\r\n";

  // file part header
  String fileHeader = "--";
  fileHeader += boundary;
  fileHeader += "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"snapshot.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n";
  
  String fileFooter = "\r\n--";
  fileFooter += boundary;
  fileFooter += "--\r\n";

  size_t totalLen = body.length() + fileHeader.length() + fb->len + fileFooter.length();
  http.addHeader("Content-Length", String(totalLen));

  uint8_t* buf = (uint8_t*)malloc(totalLen);
  if (!buf) {
    Serial.println("[Upload] malloc failed");
    http.end();
    return false;
  }
  size_t pos = 0;
  memcpy(buf + pos, body.c_str(), body.length());             pos += body.length();
  memcpy(buf + pos, fileHeader.c_str(), fileHeader.length()); pos += fileHeader.length();
  memcpy(buf + pos, fb->buf, fb->len);                        pos += fb->len;
  memcpy(buf + pos, fileFooter.c_str(), fileFooter.length()); pos += fileFooter.length();

  int httpCode = http.POST(buf, totalLen);
  esp_task_wdt_reset();
  free(buf);
  http.end();

  Serial.printf("[Upload] HTTP response: %d\n", httpCode);
  return (httpCode == 200);
}

static void publish_snapshot_done(const char* session_id, bool success) {
  StaticJsonDocument<192> doc;
  doc["node_id"]    = NODE_ID;
  doc["session_id"] = session_id;
  doc["status"]     = success ? "uploaded" : "failed";
  doc["storage"]    = success ? "backend" : "none";
  char buf[192];
  serializeJson(doc, buf, sizeof(buf));
  mqtt.publish(TOPIC_SNAPSHOT_DONE, buf);
}

static void TaskSnapshot(void*) {
  esp_task_wdt_add(NULL);
  for (;;) {
    esp_task_wdt_reset();
    if (g_snapshotRequested) {
      g_snapshotRequested = false;
      char sid[32];
      strncpy(sid, g_sessionId, sizeof(sid) - 1);
      sid[sizeof(sid) - 1] = '\0';

      // Capture cached telemetry values
      portENTER_CRITICAL(&g_telemetryMux);
      float ph = g_node1_ph;
      float temp = g_node1_temp;
      portEXIT_CRITICAL(&g_telemetryMux);

      bool irOn = g_irLedEnabled;
      if (irOn) {
        digitalWrite(IR_LED_PIN, HIGH);
        vTaskDelay(pdMS_TO_TICKS(200));  // tunggu LED stabil
      }

      camera_fb_t* fb = camera_capture();

      if (irOn) {
        digitalWrite(IR_LED_PIN, LOW);
      }

      if (fb) {
        bool ok = (WiFi.status() == WL_CONNECTED) && upload_snapshot(fb, sid, ph, temp, irOn);
        camera_release_frame(fb);
        if (mqtt.connected()) publish_snapshot_done(sid, ok);
        Serial.printf("[Snapshot] Data upload %s (pH: %.2f, Temp: %.2f)\n", ok ? "OK" : "FAILED", ph, temp);
      } else {
        if (mqtt.connected()) publish_snapshot_done(sid, false);
      }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

static void TaskMQTT(void*) {
  esp_task_wdt_add(NULL);
  TickType_t lastWifiReconnect = xTaskGetTickCount();
  TickType_t lastMqttReconnect = xTaskGetTickCount();
  for (;;) {
    if (WiFi.status() != WL_CONNECTED &&
        xTaskGetTickCount() - lastWifiReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL)) {
      wifi_connect();
      lastWifiReconnect = xTaskGetTickCount();
    }
    if (!mqtt.connected() &&
        xTaskGetTickCount() - lastMqttReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL)) {
      mqtt_connect();
      lastMqttReconnect = xTaskGetTickCount();
    }
    mqtt.loop();
    esp_task_wdt_reset();
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n[Node3] SiNila DATA COLLECTION Node booting...");
  // Beri waktu RF calibration dan power rail ESP32-CAM AI-Thinker stabil
  // sebelum menyentuh WiFi stack. Tanpa ini WiFi.begin() dipanggil saat
  // kristal 40MHz dan regulator AMS1117 belum settle (~1-2 detik post-boot).
  delay(2000);

  pinMode(IR_LED_PIN, OUTPUT);
  digitalWrite(IR_LED_PIN, LOW);

  // WDT diinit sebelum wifi_connect() agar esp_task_wdt_reset() di dalam
  // wifi_connect() dapat berjalan tanpa error "task not found".
  esp_task_wdt_config_t wdt_config = {
    .timeout_ms     = 15000,
    .idle_core_mask = 0,
    .trigger_panic  = true,
  };
  esp_err_t err = esp_task_wdt_init(&wdt_config);
  if (err != ESP_OK) esp_task_wdt_reconfigure(&wdt_config);
  esp_task_wdt_add(NULL);  // daftarkan setup task ke WDT

  // WiFi diinit sebelum camera_init().
  // LEDC XCLK 20MHz OV2640 (GPIO0) dapat mengganggu radio WiFi jika
  // camera sudah aktif duluan pada ESP32-CAM AI-Thinker.
  WiFi.persistent(false);
  // setAutoReconnect dibiarkan default (true) agar IDF dapat retry internal
  // jika DHCP router drop di tengah handshake — terutama penting untuk
  // mobile hotspot (Redmi). TaskMQTT tetap mengelola reconnect manual.
  WiFi.mode(WIFI_STA);
  wifi_connect();
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[Node3] WiFi failed - restarting in 3s");
    delay(3000);
    ESP.restart();
  }
  mqtt_connect();

  if (!camera_init()) {
    Serial.println("[Node3] FATAL: Camera init failed - restarting in 3s");
    delay(3000);
    ESP.restart();
  }

  xTaskCreatePinnedToCore(TaskSnapshot, "Snapshot", 8192, NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(TaskMQTT,     "MQTT",     4096, NULL, 3, NULL, 1);

  esp_task_wdt_delete(NULL);  // hapus setup task dari WDT, tasks atur sendiri
  Serial.println("[Node3] Data Collection tasks started");
}

void loop() { vTaskDelete(NULL); }
