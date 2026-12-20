#include "feeder.h"
#include "config.h"
#include <ESP32Servo.h>
#include <time.h>
#include <esp_task_wdt.h>

static Servo g_servo;
static FeederStatus g_status = {0, -1.0f, false, 0, 0, true, false, FEED_DISPENSE_ANGLE};
static SemaphoreHandle_t g_statusMutex;
static volatile bool g_publishPending = false;
static portMUX_TYPE  g_publishMux     = portMUX_INITIALIZER_UNLOCKED;

// Clock-based schedule
struct FeedTime { uint8_t hour; uint8_t minute; };
static FeedTime     g_schedules[MAX_FEED_SCHEDULES] = {
  {7, 0}, {12, 0}, {17, 0}
};
static int          g_scheduleCount = 3;
static portMUX_TYPE g_schedMux      = portMUX_INITIALIZER_UNLOCKED;

// Double-fire prevention (F-02b/F-10: qualified by day-of-year, not just hour+minute,
// so a single schedule entry fires again the next day instead of blocking forever)
static int  g_lastFiredYday   = -1;
static int  g_lastFiredHour   = -1;
static int  g_lastFiredMin    = -1;
static bool g_bootGraceDone   = false;

// Manual feed flag (set from MQTT callback task, cleared in feeder_tick task)
static volatile bool g_manualFeedPending = false;

#ifdef MODE_UJI
// UJI: dosis berjalan (ditulis TaskFeeder saja) + salinan siap-kirim untuk TaskMQTT.
static uint32_t  g_pendUjiId = 0, g_pendTrx = 0;   // dari callback, dijaga g_publishMux
static FeederUji g_ujiCur  = {};
static FeederUji g_ujiDone = {};
static bool      g_ujiReady = false;

#endif
typedef enum { IDLE, CHECK_OVERRIDE, DISPENSING, MEASURING } FeederState;
static FeederState g_state = IDLE;

static float read_ultrasonic_median() {
  long readings[FEED_MEASURE_SAMPLES];
  for (int i = 0; i < FEED_MEASURE_SAMPLES; i++) {
    digitalWrite(TRIG_PIN, LOW); delayMicroseconds(2);
    digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);
    digitalWrite(TRIG_PIN, LOW);
    readings[i] = pulseIn(ECHO_PIN, HIGH, 30000UL);
    delay(10);
    esp_task_wdt_reset();
  }
  for (int i = 1; i < FEED_MEASURE_SAMPLES; i++) {
    long key = readings[i]; int j = i - 1;
    while (j >= 0 && readings[j] > key) { readings[j+1] = readings[j]; j--; }
    readings[j+1] = key;
  }
  long median = readings[FEED_MEASURE_SAMPLES / 2];
  if (median == 0) return -1.0f;
  float dist = median * 0.034f / 2.0f;
  return (dist < 2.0f || dist > 400.0f) ? -1.0f : dist;
}

void feeder_init() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);
  g_servo.setPeriodHertz(50);
  g_servo.attach(SERVO_PIN, 500, 2400);
  g_servo.write(FEED_CLOSE_ANGLE);
  delay(500);
  g_servo.detach();   // F-02c: commanded closed before dropping signal; idle-detached from here on
  g_statusMutex = xSemaphoreCreateMutex();
  if (g_statusMutex == NULL) {
    // F-11: this happens before esp_task_wdt_init() runs in setup() -- hanging
    // here would leave the device dead with no automatic recovery. Restart instead.
    Serial.println("[Feeder] FATAL: mutex create failed -- restart");
    Serial.flush();
    delay(1000);
    ESP.restart();
  }
  Serial.println("[Feeder] Initialized -- clock-based scheduling active");
}

void feeder_tick() {
  switch (g_state) {

    case IDLE: {
      time_t now_t = time(nullptr);
      struct tm t;
      localtime_r(&now_t, &t);

      // NTP not yet synced (year < 2020) -- skip all feeds
      if (t.tm_year < 120) {
        if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
          g_status.ntp_synced = false;
          xSemaphoreGive(g_statusMutex);
        }
        break;
      }

      if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        g_status.ntp_synced = true;
        xSemaphoreGive(g_statusMutex);
      }

      // F-02b: boot grace -- the first time NTP is confirmed synced after boot,
      // treat the minute currently in progress as already-fired. Otherwise a
      // reboot landing inside an already-fired schedule minute (e.g. WDT panic
      // from F-02a) would re-dispense once NTP catches up. This can skip one
      // legitimate feeding if reboot lands exactly on a schedule minute --
      // intended trade-off: a missed dose is safer than an uncommanded double
      // dose in a biofloc pond.
      if (!g_bootGraceDone) {
        g_lastFiredYday = t.tm_yday;
        g_lastFiredHour = t.tm_hour;
        g_lastFiredMin  = t.tm_min;
        g_bootGraceDone = true;
      }

      // Manual feed (bypass schedule, highest priority)
      bool manual = false;
      portENTER_CRITICAL(&g_publishMux);
      manual = g_manualFeedPending;
      if (manual) g_manualFeedPending = false;
#ifdef MODE_UJI
      uint32_t pendId = g_pendUjiId, pendTrx = g_pendTrx;
#endif
      portEXIT_CRITICAL(&g_publishMux);
      if (manual) {
#ifdef MODE_UJI
        g_ujiCur = {};
        g_ujiCur.uji_id = pendId; g_ujiCur.t_rx = pendTrx; g_ujiCur.t_tick = millis();
#endif
        Serial.println("[Feeder] Manual feed triggered");
        g_state = DISPENSING;
        break;
      }

      // Clock-based schedule check
      portENTER_CRITICAL(&g_schedMux);
      int count = g_scheduleCount;
      FeedTime sched[MAX_FEED_SCHEDULES];
      memcpy(sched, g_schedules, sizeof(FeedTime) * count);
      portEXIT_CRITICAL(&g_schedMux);

      for (int i = 0; i < count; i++) {
        if (t.tm_hour == (int)sched[i].hour && t.tm_min == (int)sched[i].minute) {
          if (g_lastFiredYday != t.tm_yday || g_lastFiredHour != t.tm_hour || g_lastFiredMin != t.tm_min) {
            g_lastFiredYday = t.tm_yday;
            g_lastFiredHour = t.tm_hour;
            g_lastFiredMin  = t.tm_min;
#ifdef MODE_UJI
            g_ujiCur = {};
            g_ujiCur.t_tick = millis();
#endif
            g_state = CHECK_OVERRIDE;
          }
          break;
        }
      }
      break;
    }

    case CHECK_OVERRIDE: {
      if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) != pdTRUE) {
        Serial.println("[Feeder] mutex timeout in CHECK_OVERRIDE");
        g_state = IDLE;
        break;
      }
      bool skip_override = g_status.override_status;
      bool sched_enabled = g_status.schedule_enabled;
      if (skip_override) g_status.override_status = false;
      xSemaphoreGive(g_statusMutex);

      if (!sched_enabled) {
        Serial.println("[Feeder] SKIPPED -- schedule disabled");
        g_state = IDLE;
        break;
      }
      if (skip_override) {
        Serial.println("[Feeder] SKIPPED -- override active");
        g_state = IDLE;
        break;
      }
      g_state = DISPENSING;
      break;
    }

    case DISPENSING: {
      Serial.println("[Feeder] DISPENSING");
      int adaptive_ms   = 0;
      int dispense_angle = FEED_DISPENSE_ANGLE;
      if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        adaptive_ms    = (g_status.adaptive_duration_seconds > 0)
                         ? g_status.adaptive_duration_seconds * 1000 : 0;
        dispense_angle = g_status.dispense_angle;
        xSemaphoreGive(g_statusMutex);
      }
      int hold_ms = (adaptive_ms > 0) ? adaptive_ms : FEED_HOLD_MS;

      // F-02c: servo is detached while idle -- re-attach before commanding it
      g_servo.setPeriodHertz(50);
      g_servo.attach(SERVO_PIN, 500, 2400);
      delay(50);
      g_servo.write(dispense_angle);
#ifdef MODE_UJI
      g_ujiCur.t_servo_open = millis();
      g_ujiCur.hold_ms      = hold_ms;
#endif

      // F-02a: chunked hold, resetting the WDT every iteration, so a legitimate
      // dose up to FEED_DURATION_MAX_S (60s) never trips the 15s task WDT timeout.
      // This keeps the backend's 60s limit legal instead of lowering it here.
      int remaining_ms = hold_ms;
      while (remaining_ms > 0) {
        int chunk = (remaining_ms > 250) ? 250 : remaining_ms;
        vTaskDelay(pdMS_TO_TICKS(chunk));
        esp_task_wdt_reset();
        remaining_ms -= chunk;
      }

      g_servo.write(FEED_CLOSE_ANGLE);
#ifdef MODE_UJI
      g_ujiCur.t_servo_close = millis();
#endif
      vTaskDelay(pdMS_TO_TICKS(500));
      g_servo.detach();   // F-02c: drop PWM signal while idle -- immune to brownout glitch
      if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        g_status.duration_seconds = (hold_ms + 500) / 1000;
        xSemaphoreGive(g_statusMutex);
      }
      g_state = MEASURING;
      break;
    }

    case MEASURING: {
      float level = read_ultrasonic_median();
      if (xSemaphoreTake(g_statusMutex, pdMS_TO_TICKS(50)) != pdTRUE) {
        Serial.println("[Feeder] mutex timeout in MEASURING");
        g_state = IDLE;
        break;
      }
      g_status.feed_level  = level;
      g_status.feed_amount++;
      int snap_count = g_status.feed_amount;
      xSemaphoreGive(g_statusMutex);
      portENTER_CRITICAL(&g_publishMux);
      g_publishPending = true;
      portEXIT_CRITICAL(&g_publishMux);
      Serial.printf("[Feeder] Feed #%d done. Level: %.1f cm\n", snap_count, level);
#ifdef MODE_UJI
      g_ujiCur.t_done = millis();
      if (g_ujiCur.t_rx) {
        Serial.printf("[UJI] FEED id=%lu antre_tick=%lu ms T_servo=%lu ms (perintah->servo buka) "
                      "tahan=%lu ms total=%lu ms\n",
                      (unsigned long)g_ujiCur.uji_id,
                      (unsigned long)(g_ujiCur.t_tick - g_ujiCur.t_rx),
                      (unsigned long)(g_ujiCur.t_servo_open - g_ujiCur.t_rx),
                      (unsigned long)(g_ujiCur.t_servo_close - g_ujiCur.t_servo_open),
                      (unsigned long)(g_ujiCur.t_done - g_ujiCur.t_rx));
      }
      portENTER_CRITICAL(&g_publishMux);
      g_ujiDone  = g_ujiCur;
      g_ujiReady = true;
      portEXIT_CRITICAL(&g_publishMux);
#endif
      g_state = IDLE;
      break;
    }
  }
}

void feeder_set_override(bool override_on) {
  xSemaphoreTake(g_statusMutex, portMAX_DELAY);
  g_status.override_status = override_on;
  xSemaphoreGive(g_statusMutex);
}

void feeder_set_adaptive_duration(int seconds) {
  // F-02a: defence-in-depth clamp -- firmware is the last line of defence and
  // must not rely on backend validation alone.
  if (seconds < 0) seconds = 0;
  if (seconds > FEED_DURATION_MAX_S) seconds = FEED_DURATION_MAX_S;
  xSemaphoreTake(g_statusMutex, portMAX_DELAY);
  g_status.adaptive_duration_seconds = seconds;
  xSemaphoreGive(g_statusMutex);
}

void feeder_set_dispense_angle(int angle) {
  if (angle < 0 || angle > 180) return;
  xSemaphoreTake(g_statusMutex, portMAX_DELAY);
  g_status.dispense_angle = angle;
  xSemaphoreGive(g_statusMutex);
  Serial.printf("[Feeder] Dispense angle set to %d deg\n", angle);
}

void feeder_set_schedule_enabled(bool enabled) {
  xSemaphoreTake(g_statusMutex, portMAX_DELAY);
  g_status.schedule_enabled = enabled;
  xSemaphoreGive(g_statusMutex);
}

void feeder_set_schedules(int count, const uint8_t hours[], const uint8_t minutes[]) {
  int n = (count < MAX_FEED_SCHEDULES) ? count : MAX_FEED_SCHEDULES;
  portENTER_CRITICAL(&g_schedMux);
  g_scheduleCount = n;
  for (int i = 0; i < n; i++) {
    g_schedules[i].hour   = hours[i];
    g_schedules[i].minute = minutes[i];
  }
  portEXIT_CRITICAL(&g_schedMux);
  Serial.printf("[Feeder] Schedules updated: %d entries\n", n);
}

#ifndef MODE_UJI
void feeder_trigger_manual() {
#else
void feeder_trigger_manual(uint32_t uji_id, uint32_t t_rx) {
#endif
  portENTER_CRITICAL(&g_publishMux);
  g_manualFeedPending = true;
#ifdef MODE_UJI
  g_pendUjiId = uji_id;
  g_pendTrx   = t_rx;
#endif
  portEXIT_CRITICAL(&g_publishMux);
  Serial.println("[Feeder] Manual feed flag set");
}

FeederStatus feeder_get_status() {
  xSemaphoreTake(g_statusMutex, portMAX_DELAY);
  FeederStatus snap = g_status;
  xSemaphoreGive(g_statusMutex);
  return snap;
}

bool feeder_consume_publish_flag() {
  portENTER_CRITICAL(&g_publishMux);
  bool p = g_publishPending;
  g_publishPending = false;
  portEXIT_CRITICAL(&g_publishMux);
  return p;
#ifdef MODE_UJI
}

bool feeder_consume_uji(FeederUji* out) {
  bool ready;
  portENTER_CRITICAL(&g_publishMux);
  ready = g_ujiReady;
  if (ready) { *out = g_ujiDone; g_ujiReady = false; }
  portEXIT_CRITICAL(&g_publishMux);
  return ready;
#endif
}
