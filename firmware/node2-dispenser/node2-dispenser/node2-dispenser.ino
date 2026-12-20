#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>
#include "config.h"
#include "feeder.h"
#include "pantilt.h"

// MODE_UJI (config.h) menambahkan pewaktu perintah pakan -> servo untuk uji meja Bab 6:
// baris serial "[UJI] ..." dan publish ke TOPIC_UJI. Perilaku pakan tidak berubah.
// Panduan: docs/uji-meja-alat.md.
#ifdef MODE_UJI
#define TOPIC_UJI "sinila/test/node2/uji"   // topik uji, di luar kontrak produksi
#endif

static WiFiClient   wifiClient;
static PubSubClient mqtt(wifiClient);

struct OverrideCmd     { bool override_on; };
struct PanTiltQueueCmd { int pan; int tilt; };
struct DurationCmd     { int duration_seconds; };
struct AngleCmd        { int angle; };
struct ScheduleCmd     { bool enabled; };
struct ScheduleTimesCmd {
  int     count;
  uint8_t hours[MAX_FEED_SCHEDULES];
  uint8_t minutes[MAX_FEED_SCHEDULES];
};

static QueueHandle_t g_overrideQueue;
static QueueHandle_t g_panTiltQueue;
static QueueHandle_t g_durationQueue;
static QueueHandle_t g_angleQueue;
static QueueHandle_t g_scheduleQueue;
static QueueHandle_t g_scheduleTimesQueue;

// F-04: liveness watchdog -- millis() of the last SUCCESSFUL telemetry publish
static volatile uint32_t g_lastPubOkMs = 0;

static void on_mqtt_message(char* topic, byte* payload, unsigned int len) {
#ifdef MODE_UJI
  uint32_t t_rx = millis();  // UJI: pesan tiba di node
#endif
  StaticJsonDocument<512> doc;
  if (deserializeJson(doc, payload, len) != DeserializationError::Ok) return;

  if (strcmp(topic, TOPIC_FEED_CMD) == 0) {
    if (doc["manual_feed"] | false) {
#ifndef MODE_UJI
      feeder_trigger_manual();
#else
      uint32_t uji_id = doc["uji_id"] | 0u;
      Serial.printf("[UJI] RX feed/command id=%lu t=%lu\n", (unsigned long)uji_id, (unsigned long)t_rx);
      feeder_trigger_manual(uji_id, t_rx);
#endif
      return;
    }
    OverrideCmd cmd = { doc["override"] | false };
    xQueueSend(g_overrideQueue, &cmd, 0);
  }
  else if (strcmp(topic, TOPIC_SCHEDULE_CMD) == 0) {
    ScheduleCmd cmd = { doc["enabled"] | true };
    xQueueSend(g_scheduleQueue, &cmd, 0);
  }
  else if (strcmp(topic, TOPIC_SCHEDULE_TIMES) == 0) {
    JsonArray arr = doc["schedules"].as<JsonArray>();
    if (arr.isNull()) return;
    ScheduleTimesCmd cmd = {};
    cmd.count = 0;
    for (JsonObject entry : arr) {
      if (cmd.count >= MAX_FEED_SCHEDULES) break;
      cmd.hours[cmd.count]   = entry["hour"]   | 0;
      cmd.minutes[cmd.count] = entry["minute"] | 0;
      cmd.count++;
    }
    xQueueSend(g_scheduleTimesQueue, &cmd, 0);
  }
  else if (strcmp(topic, TOPIC_PANTILT_CMD) == 0) {
    PanTiltQueueCmd cmd = {
      doc["pan_angle"]  | PAN_CENTER_ANGLE,
      doc["tilt_angle"] | TILT_CENTER_ANGLE
    };
    xQueueSend(g_panTiltQueue, &cmd, 0);
  }
  else if (strcmp(topic, TOPIC_DURATION_CMD) == 0) {
    int dur = doc["duration_seconds"] | 0;
    if (dur > 0) {
      DurationCmd cmd = { dur };
      xQueueSend(g_durationQueue, &cmd, 0);
    }
  }
  else if (strcmp(topic, TOPIC_ANGLE_CMD) == 0) {
    int a = doc["dispense_angle"] | FEED_DISPENSE_ANGLE;
    if (a >= 0 && a <= 180) {
      AngleCmd cmd = { a };
      xQueueSend(g_angleQueue, &cmd, 0);
    }
  }
  // F-14: TOPIC_NODE1_TEL intentionally not handled here -- DO gating was
  // dropped from scope; node2 no longer subscribes to node1 telemetry.
}

static void wifi_connect() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("[WiFi] Connecting");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) {
    delay(500); Serial.print(".");
    esp_task_wdt_reset();
  }
  Serial.println();
  Serial.printf("[WiFi] %s: %s\n",
    WiFi.status() == WL_CONNECTED ? "Connected" : "Failed",
    WiFi.localIP().toString().c_str());
}

static void mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;
  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setCallback(on_mqtt_message);
  mqtt.setBufferSize(512);
  // F-12: stable client ID across reconnects -- a new ID per reconnect let the
  // old session's retained LWT "offline" land after the new session's "online",
  // marking a live node offline and corrupting NodeStatus history.
  String cid = String("sinila-") + NODE_ID;
  if (mqtt.connect(cid.c_str(), nullptr, nullptr, TOPIC_STATUS, 1, true, "offline")) {
    mqtt.publish(TOPIC_STATUS, "online", true);
    mqtt.subscribe(TOPIC_FEED_CMD,       1);
    mqtt.subscribe(TOPIC_SCHEDULE_CMD,   1);
    mqtt.subscribe(TOPIC_SCHEDULE_TIMES, 1);
    mqtt.subscribe(TOPIC_PANTILT_CMD,    1);
    mqtt.subscribe(TOPIC_DURATION_CMD,   1);
    mqtt.subscribe(TOPIC_ANGLE_CMD,      1);
    Serial.println("[MQTT] Connected + subscribed to all topics");
  } else {
    Serial.printf("[MQTT] Failed rc=%d\n", mqtt.state());
  }
}

static void publish_telemetry() {
  FeederStatus s = feeder_get_status();
  StaticJsonDocument<384> doc;
  doc["node_id"]          = NODE_ID;
  doc["feed_amount"]      = s.feed_amount;
  doc["feed_level"]       = s.feed_level;
  doc["override_status"]  = s.override_status;
  doc["duration_seconds"] = s.duration_seconds;
  doc["schedule_enabled"] = s.schedule_enabled;
  doc["ntp_synced"]       = s.ntp_synced;
  doc["do_estimated"]     = 0.0f;
  doc["do_status"]        = "DO_AMAN";
  doc["gating_passed"]    = true;
  char buf[384];
  serializeJson(doc, buf, sizeof(buf));
  if (mqtt.connected()) {
    if (mqtt.publish(TOPIC_TELEMETRY, buf)) {
      g_lastPubOkMs = millis();   // F-04: liveness watchdog tracker
    } else {
      Serial.println("[MQTT] Publish failed");
    }
  }
}

static void TaskFeeder(void*) {
  esp_task_wdt_add(NULL);
  for (;;) {
    feeder_tick();
    esp_task_wdt_reset();
    vTaskDelay(pdMS_TO_TICKS(1000));
  }
}

static void TaskMQTT(void*) {
  esp_task_wdt_add(NULL);
  TickType_t lastHeartbeat     = xTaskGetTickCount();
  TickType_t lastWifiReconnect = xTaskGetTickCount();
  TickType_t lastMqttReconnect = xTaskGetTickCount();
  g_lastPubOkMs = millis();   // F-04: init to now, NOT 0 -- avoids an immediate restart on boot
  for (;;) {
    if (WiFi.status() != WL_CONNECTED &&
        xTaskGetTickCount() - lastWifiReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL)) {
      wifi_connect(); lastWifiReconnect = xTaskGetTickCount();
    }
    if (!mqtt.connected() &&
        xTaskGetTickCount() - lastMqttReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL)) {
      mqtt_connect(); lastMqttReconnect = xTaskGetTickCount();
    }
    mqtt.loop();
    esp_task_wdt_reset();
    if (feeder_consume_publish_flag()) publish_telemetry();
#ifdef MODE_UJI
    FeederUji u;
    if (feeder_consume_uji(&u) && mqtt.connected()) {
      char ub[320];
      snprintf(ub, sizeof(ub),
               "{\"node_id\":\"%s\",\"aksi\":\"FEED\",\"uji_id\":%lu,\"t_src\":%lu,\"t_tick\":%lu,"
               "\"t_servo_open\":%lu,\"t_servo_close\":%lu,\"t_done\":%lu,\"hold_ms\":%d,\"t_pub\":%lu}",
               NODE_ID, (unsigned long)u.uji_id, (unsigned long)u.t_rx, (unsigned long)u.t_tick,
               (unsigned long)u.t_servo_open, (unsigned long)u.t_servo_close,
               (unsigned long)u.t_done, u.hold_ms, (unsigned long)millis());
      mqtt.publish(TOPIC_UJI, ub);
    }
#endif
    if (xTaskGetTickCount() - lastHeartbeat >= pdMS_TO_TICKS(HEARTBEAT_INTERVAL)) {
      publish_telemetry();
      lastHeartbeat = xTaskGetTickCount();
    }
    // F-04: liveness watchdog -- esp_task_wdt_reset() above only proves this
    // task is still looping, not that MQTT is actually working. Restart if no
    // telemetry publish has succeeded in MQTT_DEAD_TIMEOUT_MS.
    if (millis() - g_lastPubOkMs > MQTT_DEAD_TIMEOUT_MS) {
      Serial.println("[MQTT] No successful publish in 5 min -- restarting");
      Serial.flush();
      ESP.restart();
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

// NOT registered to WDT -- blocks on queue indefinitely (SRS 6.2)
static void TaskOverride(void*) {
  OverrideCmd cmd;
  for (;;) {
    if (xQueueReceive(g_overrideQueue, &cmd, portMAX_DELAY))
      feeder_set_override(cmd.override_on);
  }
}

// NOT registered to WDT -- sweep blocks up to ~3.6s per command (1 deg/20ms)
static void TaskPanTilt(void*) {
  PanTiltQueueCmd cmd;
  for (;;) {
    if (xQueueReceive(g_panTiltQueue, &cmd, portMAX_DELAY))
      pantilt_set_slow(cmd.pan, cmd.tilt);
  }
}

static void TaskDuration(void*) {
  DurationCmd cmd;
  for (;;) {
    if (xQueueReceive(g_durationQueue, &cmd, portMAX_DELAY))
      feeder_set_adaptive_duration(cmd.duration_seconds);
  }
}

static void TaskAngle(void*) {
  AngleCmd cmd;
  for (;;) {
    if (xQueueReceive(g_angleQueue, &cmd, portMAX_DELAY))
      feeder_set_dispense_angle(cmd.angle);
  }
}

static void TaskSchedule(void*) {
  ScheduleCmd cmd;
  for (;;) {
    if (xQueueReceive(g_scheduleQueue, &cmd, portMAX_DELAY))
      feeder_set_schedule_enabled(cmd.enabled);
  }
}

static void TaskScheduleTimes(void*) {
  ScheduleTimesCmd cmd;
  for (;;) {
    if (xQueueReceive(g_scheduleTimesQueue, &cmd, portMAX_DELAY))
      feeder_set_schedules(cmd.count, cmd.hours, cmd.minutes);
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n[Node2] SiNila Auto-Feeder booting...");
#ifdef MODE_UJI
  Serial.println("[UJI] Firmware PENGUJIAN node2 -- feed manual butuh NTP tersinkron (internet)");
#endif
  feeder_init();
  pantilt_init();

  g_overrideQueue      = xQueueCreate(5, sizeof(OverrideCmd));
  g_panTiltQueue       = xQueueCreate(5, sizeof(PanTiltQueueCmd));
  g_durationQueue      = xQueueCreate(5, sizeof(DurationCmd));
  g_angleQueue         = xQueueCreate(5, sizeof(AngleCmd));
  g_scheduleQueue      = xQueueCreate(5, sizeof(ScheduleCmd));
  g_scheduleTimesQueue = xQueueCreate(5, sizeof(ScheduleTimesCmd));

  esp_task_wdt_config_t wdt_config = {
    .timeout_ms     = 15000,
    .idle_core_mask = 0,
    .trigger_panic  = true,
  };
  esp_err_t err = esp_task_wdt_init(&wdt_config);
  if (err != ESP_OK) esp_task_wdt_reconfigure(&wdt_config);
  esp_task_wdt_add(NULL);

  wifi_connect();
  configTime(7 * 3600, 0, NTP_SERVER_PRIMARY, NTP_SERVER_SECONDARY);
  Serial.println("[NTP] Sync requested (UTC+7 WIB)");
  mqtt_connect();

  xTaskCreatePinnedToCore(TaskFeeder,        "Feeder",    4096, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskMQTT,          "MQTT",      4096, NULL, 3, NULL, 1);
  xTaskCreatePinnedToCore(TaskOverride,      "Override",  2048, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskPanTilt,       "PanTilt",   2048, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskDuration,      "Duration",  2048, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskAngle,         "Angle",     2048, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskSchedule,      "Schedule",  2048, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskScheduleTimes, "SchedTimes",2048, NULL, 2, NULL, 1);

  esp_task_wdt_delete(NULL);
  Serial.println("[Node2] FreeRTOS tasks started");
}

void loop() { vTaskDelete(NULL); }
