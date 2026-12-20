#pragma once

// Mode uji meja (Bab 6 laporan, docs/uji-meja-alat.md). Untuk firmware lapangan biarkan
// baris di bawah dikomentari. Hapus "//" untuk menyalakan pewaktu "[UJI] ..." dan
// publish ke sinila/test/node2/uji.
#define MODE_UJI

#define WIFI_SSID       "Sinila-Demo"
#define WIFI_PASSWORD   "Sinila-1234"

#define MQTT_BROKER     "192.168.8.100"
#define MQTT_PORT       1883
#define NODE_ID         "node2"

// MQTT topics -- must match src/services/mqttService.ts exactly
#define TOPIC_TELEMETRY        "sinila/node2/telemetry"
#define TOPIC_STATUS           "sinila/node2/status"
#define TOPIC_FEED_CMD         "sinila/node2/feed/command"
#define TOPIC_SCHEDULE_CMD     "sinila/node2/schedule/command"   // payload: {"enabled": bool}
#define TOPIC_SCHEDULE_TIMES   "sinila/node2/schedule/times"     // payload: {"schedules":[{"hour":H,"minute":M},...]}
#define TOPIC_PANTILT_CMD      "sinila/node2/pantilt/command"
#define TOPIC_DURATION_CMD     "sinila/node2/duration/command"
#define TOPIC_ANGLE_CMD        "sinila/node2/angle/command"        // payload: {"dispense_angle": N}
#define TOPIC_NODE1_TEL        "sinila/node1/telemetry"          // F-14: intentionally NOT subscribed (DO gating dropped from scope) -- do not re-add the subscription

#define SERVO_PIN        13
#define TRIG_PIN         19
#define ECHO_PIN         18

#define HEARTBEAT_INTERVAL    30000   // ms
#define RECONNECT_INTERVAL     5000   // ms

#define FEED_DISPENSE_ANGLE   110     // degrees servo rotates to dispense (instant)
#define FEED_CLOSE_ANGLE       90     // degrees servo returns to closed
#define FEED_HOLD_MS         1000     // ms hold at dispense angle
#define FEED_MEASURE_SAMPLES    3     // ultrasonic median sample count
#define FEED_DURATION_MAX_S    60     // F-02a: hard cap on adaptive dispense duration, matches backend zod max

#define MAX_FEED_SCHEDULES      8     // max clock-based schedule entries

// NTP servers for wall-clock time (UTC+7 / WIB)
#define NTP_SERVER_PRIMARY    "pool.ntp.org"
#define NTP_SERVER_SECONDARY  "time.nist.gov"

// Pan/Tilt servo pins (B6 fix: corrected GPIO comments)
#define PAN_SERVO_PIN    12   // Servo Pan  (GPIO 12)
#define TILT_SERVO_PIN   14   // Servo Tilt (GPIO 14)

// Pan/Tilt angle limits
#define PAN_MIN_ANGLE      0
#define PAN_MAX_ANGLE    180
#define TILT_MIN_ANGLE     0
#define TILT_MAX_ANGLE   180
#define PAN_CENTER_ANGLE  90
#define TILT_CENTER_ANGLE 90

// Pan/Tilt sweep speed — 1 deg/20ms = smooth, ~3.6s for full 180° sweep
#define PANTILT_STEP_DEG      1     // degrees per sweep step (1 = smooth)
#define PANTILT_STEP_DELAY_MS 20    // ms between steps (20ms = no visible jerk)

// F-04: liveness watchdog -- restart if no successful telemetry publish for this long
#define MQTT_DEAD_TIMEOUT_MS  300000   // 5 minutes
