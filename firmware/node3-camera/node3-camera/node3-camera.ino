// ---------------------------------------------------------------------------
// Node 3 -- SiNila Edge Vision (ESP32-CAM AI-Thinker)
// Library WAJIB terpasang (Arduino Library Manager / arduino-cli lib install):
//   - tflm_esp32 2.0.0 (eloquentarduino) -- runtime TFLite Micro (Phase 4B)
//   - PubSubClient, ArduinoJson (sudah dipakai sejak awal)
// Board: esp32:esp32:esp32cam (core esp32 3.x). Model: model_int8.h (ikan v3).
//
// MODE_UJI (config.h) menambahkan pewaktu uji meja Bab 6 (capture, upload, burst appetite,
// memori bebas, putus WiFi paksa NF1-01): baris serial "[UJI] ...", publish ringkasan ke
// TOPIC_UJI (dibaca firmware/pengujian/uji-alat.ts), dan salinan Serial ke MQTT.
// Perilaku kamera dan inferensi tidak berubah. Panduan: docs/uji-meja-alat.md.
// ---------------------------------------------------------------------------
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <esp_task_wdt.h>
#include <esp_heap_caps.h>   // heap_caps_malloc utk buffer upload di PSRAM (XGA)
#include "esp_camera.h"
#include "img_converters.h"  // frame2jpg -- encode frame GRAYSCALE jadi JPEG
#include "config.h"
#include "camera.h"
#include "inference.h"

static WiFiClient   wifiClient;
static PubSubClient mqtt(wifiClient);

#ifdef MODE_UJI
#define TOPIC_UJI "sinila/test/node3/uji"   // topik uji, di luar kontrak produksi
#define TOPIC_LOG "sinila/test/node3/log"   // salinan Serial (serial_mqtt.h)
#define TOPIC_UJI_CMD "sinila/test/node3/cmd"  // UJI NF1-01: {"aksi":"WIFI_OFF","detik":N}
// UJI NF1-01: putus WiFi paksa (tanpa MQTT DISCONNECT -> broker melihat putus mendadak + LWT)
static volatile bool     g_wifiOffReq   = false;
static volatile uint32_t g_wifiOffMs    = 0;
static uint32_t          g_wifiOffUntil = 0;
// UJI: id ("uji_id" di payload) & millis() tiba untuk perintah snapshot / burst CV.
static volatile uint32_t g_snapUjiId = 0, g_snapTrx = 0;
static volatile uint32_t g_cvUjiId   = 0, g_cvTrx   = 0;
static uint32_t          g_lastPostMs = 0;   // durasi http.POST terakhir (upload_snapshot)

// Publish ringkasan UJI. Dipanggil dari task kamera, pola sama dengan
// publish_snapshot_done() yang sudah ada di firmware produksi.
// Task kamera dan task MQTT sama-sama publish; PubSubClient tidak thread-safe.
static SemaphoreHandle_t g_pubMutex;
static bool mqtt_pub(const char* topic, const char* payload) {
  xSemaphoreTake(g_pubMutex, portMAX_DELAY);
  bool ok = mqtt.publish(topic, payload);
  xSemaphoreGive(g_pubMutex);
  return ok;
}

static void uji_publish(const char* json) {
  if (mqtt.connected()) mqtt_pub(TOPIC_UJI, json);
}

#endif
// ---------------------------------------------------------------------------
// Global state -- volatile for cross-task visibility (thread safety SRS constraint)
// ---------------------------------------------------------------------------
static volatile bool g_snapshotRequested = false;
static char g_sessionId[32] = {0};

// IR LED control flag -- toggled via TOPIC_CV_CONTROL
static volatile bool g_irLedEnabled = true;  // Default: IR LED aktif saat snapshot

// Dataset batch collection state
static volatile bool g_datasetRequested  = false;
static volatile int  g_datasetCount      = 0;
static volatile int  g_datasetIntervalMs = 2000;
static char          g_datasetSessionId[64] = {0};

// CV appetite burst state (Phase 4B)
static volatile bool g_cvRequested  = false;
static volatile int  g_cvFrames     = CV_DEFAULT_FRAMES;
static volatile int  g_cvIntervalMs = CV_DEFAULT_INTERVAL_MS;
static char          g_cvSessionId[64] = {0};

// probs mentah per-frame valid. Di .bss, BUKAN stack: 300 x 4 B = 1200 B, dan
// stack TaskAppetite hanya 12 KB. Hanya disentuh TaskAppetite.
static float         g_cvProbs[CV_MAX_FRAMES];

// Frame bukti: salinan mentah GRAYSCALE dari frame ber-P(ikan) tertinggi selama
// burst. Kita belum tahu mana yang terbaik sampai burst usai, jadi salin (memcpy
// ~786 KB di PSRAM, hanya saat ada maksimum baru) lalu encode SEKALI di akhir --
// jauh lebih murah daripada meng-encode tiap kali maksimum bergeser (382 ms).
// Sekali dialokasikan, dipakai ulang selamanya: menghindari fragmentasi PSRAM.
static uint8_t*      g_cvBestFrame = NULL;
static size_t        g_cvBestLen   = 0;
static int           g_cvBestW     = 0;
static int           g_cvBestH     = 0;

// Mutual exclusion kamera: TaskSnapshot / TaskDataset / TaskAppetite tidak boleh
// memakai kamera bersamaan (TaskAppetite mengganti pixel format JPEG<->GRAYSCALE).
static SemaphoreHandle_t g_camMutex;

// ---------------------------------------------------------------------------
// MQTT callback -- must use strcmp, not String comparison (SRS constraint)
// ---------------------------------------------------------------------------
static void on_mqtt_message(char* topic, byte* payload, unsigned int len) {
#ifdef MODE_UJI
  uint32_t t_rx = millis();  // UJI: pesan tiba di node
#endif
  // ---- TOPIC_SNAPSHOT_CMD ------------------------------------------------
  if (strcmp(topic, TOPIC_SNAPSHOT_CMD) == 0) {
#ifndef MODE_UJI
    StaticJsonDocument<128> doc;
#else
    // 256 (produksi 128): payload backend + uji_id bisa melewati 128 B.
    StaticJsonDocument<256> doc;
    g_snapTrx   = t_rx;
    g_snapUjiId = 0;
#endif
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
#ifdef MODE_UJI
      g_snapUjiId = doc["uji_id"] | 0u;
#endif
      const char* sid = doc["session_id"] | "";
      strncpy(g_sessionId, sid, sizeof(g_sessionId) - 1);
      g_sessionId[sizeof(g_sessionId) - 1] = '\0';
    } else {
      g_sessionId[0] = '\0';
    }
    g_snapshotRequested = true;
    Serial.println("[MQTT] Snapshot command received");

  // ---- TOPIC_CV_CONTROL --------------------------------------------------
  } else if (strcmp(topic, TOPIC_CV_CONTROL) == 0) {
    // Payload: {"ir_led_enabled": true|false}
    // NOTE: Do NOT use String class here (SRS constraint -- MQTT callback)
    StaticJsonDocument<128> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      if (doc.containsKey("ir_led_enabled")) {
        g_irLedEnabled = doc["ir_led_enabled"].as<bool>();
        Serial.printf("[MQTT] IR LED %s\n", g_irLedEnabled ? "enabled" : "disabled");
      } else {
        Serial.println("[MQTT] cv/control: missing key 'ir_led_enabled'");
      }
    } else {
      Serial.println("[MQTT] cv/control: JSON parse error");
    }

  // ---- TOPIC_DATASET_CMD -------------------------------------------------
  } else if (strcmp(topic, TOPIC_DATASET_CMD) == 0) {
    // Payload: {"count": N, "interval_ms": X, "session_id": "abc"}
    // NOTE: Do NOT use String class here (SRS constraint -- MQTT callback)
    StaticJsonDocument<256> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      int  count       = doc["count"]       | 1;
      int  interval_ms = doc["interval_ms"] | 2000;
      const char* sid  = doc["session_id"]  | "";

      // Validate & clamp count (prevent abuse -- max 100 frame)
      if (count < 1)   count = 1;
      if (count > 100) count = 100;

      // Validate minimum interval for IR LED thermal safety (SRS 6.5)
      // Minimum 2000ms cooldown antar-snapshot
      if (interval_ms < 2000) interval_ms = 2000;

      g_datasetCount      = count;
      g_datasetIntervalMs = interval_ms;
      strncpy(g_datasetSessionId, sid, sizeof(g_datasetSessionId) - 1);
      g_datasetSessionId[sizeof(g_datasetSessionId) - 1] = '\0';
      g_datasetRequested = true;

      Serial.printf("[MQTT] Dataset collection: %d frames, interval %dms\n",
                    count, interval_ms);
    } else {
      Serial.println("[MQTT] dataset/command: JSON parse error");
    }

  // ---- TOPIC_CV_COMMAND (Phase 4B) ----------------------------------------
#ifdef MODE_UJI
  } else if (strcmp(topic, TOPIC_UJI_CMD) == 0) {
    StaticJsonDocument<96> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok &&
        strcmp(doc["aksi"] | "", "WIFI_OFF") == 0) {
      g_wifiOffMs  = (uint32_t)(doc["detik"] | 0) * 1000u;
      g_wifiOffReq = true;
    }
#endif
  } else if (strcmp(topic, TOPIC_CV_COMMAND) == 0) {
    // Payload: {node_id, phase:"appetite", session_id, frames?:N, interval_ms?:M}
    // NOTE: Do NOT use String class here (SRS constraint -- MQTT callback)
    StaticJsonDocument<256> doc;
    if (deserializeJson(doc, payload, len) == DeserializationError::Ok) {
      const char* phase = doc["phase"] | "";
      if (strcmp(phase, "appetite") != 0) {
        Serial.printf("[MQTT] cv/command: phase '%s' tidak dikenal\n", phase);
        return;
      }
      int frames      = doc["frames"]      | CV_DEFAULT_FRAMES;
      int interval_ms = doc["interval_ms"] | CV_DEFAULT_INTERVAL_MS;
      if (frames < 1)             frames = 1;
      if (frames > CV_MAX_FRAMES) frames = CV_MAX_FRAMES;
      if (interval_ms < 200)      interval_ms = 200;   // beri kamera napas antar capture

      const char* sid = doc["session_id"] | "";
      strncpy(g_cvSessionId, sid, sizeof(g_cvSessionId) - 1);
      g_cvSessionId[sizeof(g_cvSessionId) - 1] = '\0';
      g_cvFrames     = frames;
      g_cvIntervalMs = interval_ms;
#ifdef MODE_UJI
      g_cvUjiId      = doc["uji_id"] | 0u;
      g_cvTrx        = t_rx;
#endif
      g_cvRequested  = true;
      Serial.printf("[MQTT] CV appetite burst: %d frames, interval %dms\n",
                    frames, interval_ms);
    } else {
      Serial.println("[MQTT] cv/command: JSON parse error");
    }
  }
}

// ---------------------------------------------------------------------------
// WiFi connect -- esp_task_wdt_reset() inside loop (SRS 6.2)
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// MQTT connect -- LWT "offline", publish "online" after connect (SRS 6.3)
// ---------------------------------------------------------------------------
static void mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;
  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setCallback(on_mqtt_message);
  // 8192: payload appetite membawa `probs` mentah, kini sampai CV_MAX_FRAMES=300
  // float (~12 B per float terserialisasi) = ~3,6 KB. PubSubClient DIAM SAJA bila
  // payload melebihi buffer -- publish_appetite() mengecek nilai baliknya.
  mqtt.setBufferSize(8192);
  String cid = String("sinila-") + NODE_ID + "-" + String(millis());
  if (mqtt.connect(cid.c_str(), nullptr, nullptr, TOPIC_STATUS, 1, true, "offline")) {
    mqtt.publish(TOPIC_STATUS, "online", true);
    mqtt.subscribe(TOPIC_SNAPSHOT_CMD, 1);
    mqtt.subscribe(TOPIC_CV_CONTROL,   1);
    mqtt.subscribe(TOPIC_DATASET_CMD,  1);
    mqtt.subscribe(TOPIC_CV_COMMAND,   1);
#ifdef MODE_UJI
    mqtt.subscribe(TOPIC_UJI_CMD,      1);
#endif
    Serial.println("[MQTT] Connected, LWT registered");
  } else {
    Serial.printf("[MQTT] Failed rc=%d\n", mqtt.state());
  }
}

// ---------------------------------------------------------------------------
// HTTP multipart/form-data POST of JPEG to backend
// IR LED must already be OFF before this is called (thermal safety -- SRS 6.5)
// ---------------------------------------------------------------------------
static bool upload_snapshot(camera_fb_t* fb, const char* session_id) {
  HTTPClient http;
  char url[128];
  snprintf(url, sizeof(url), "http://%s:%d%s", BACKEND_HOST, BACKEND_PORT, SNAPSHOT_UPLOAD_PATH);
  http.begin(url);

  const char* boundary = "----ESP32Boundary";
  char contentType[64];
  snprintf(contentType, sizeof(contentType), "multipart/form-data; boundary=%s", boundary);
  http.addHeader("Content-Type", contentType);

  // Build text-part of multipart body using String (OK outside MQTT callback)
  String body = "";
  // node_id field
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"node_id\"\r\n\r\n";
  body += NODE_ID; body += "\r\n";
  // mode field
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"mode\"\r\n\r\n";
  body += "DAY\r\n";
  // trigger field
  body += "--"; body += boundary; body += "\r\n";
  body += "Content-Disposition: form-data; name=\"trigger\"\r\n\r\n";
  body += "manual\r\n";
  // session_id field (only if provided)
  if (session_id && strlen(session_id) > 0) {
    body += "--"; body += boundary; body += "\r\n";
    body += "Content-Disposition: form-data; name=\"session_id\"\r\n\r\n";
    body += session_id; body += "\r\n";
  }
  // file part header
  String fileHeader = "--";
  fileHeader += boundary;
  fileHeader += "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"snapshot.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n";
  // closing boundary
  String fileFooter = "\r\n--";
  fileFooter += boundary;
  fileFooter += "--\r\n";

  size_t totalLen = body.length() + fileHeader.length() + fb->len + fileFooter.length();
  http.addHeader("Content-Length", String(totalLen));

  // PSRAM untuk buffer upload. Angka terukur (bukan perkiraan): JPEG XGA warna
  // dari sensor pada JPEG_QUALITY=10 rata-rata ~85 KB (test_model/image_test/),
  // sedangkan heap internal bebas ~260 KB yang dipakai bersama WiFi/TLS.
  // Jadi malloc() biasa SEBENARNYA masih muat -- PSRAM dipakai supaya DRAM
  // internal tetap lega dan tidak bergantung pada fragmentasi heap saat gambar
  // ramai detail. Fallback ke malloc() bila PSRAM tak ada.
  uint8_t* buf = (uint8_t*)heap_caps_malloc(totalLen, MALLOC_CAP_SPIRAM);
  if (!buf) buf = (uint8_t*)malloc(totalLen);
  if (!buf) {
    Serial.printf("[Upload] alloc %u B FAILED -- PSRAM & heap internal tak cukup\n",
                  (unsigned)totalLen);
    http.end();
    return false;
  }
  size_t pos = 0;
  memcpy(buf + pos, body.c_str(), body.length());             pos += body.length();
  memcpy(buf + pos, fileHeader.c_str(), fileHeader.length()); pos += fileHeader.length();
  memcpy(buf + pos, fb->buf, fb->len);                        pos += fb->len;
  memcpy(buf + pos, fileFooter.c_str(), fileFooter.length()); pos += fileFooter.length();

#ifdef MODE_UJI
  uint32_t tPost = millis();
#endif
  int httpCode = http.POST(buf, totalLen);
#ifdef MODE_UJI
  g_lastPostMs = millis() - tPost;  // UJI: kirim body + tunggu respons 200 backend
#endif
  esp_task_wdt_reset(); // Reset WDT after long upload
  free(buf);
  http.end();

  Serial.printf("[Upload] HTTP response: %d\n", httpCode);
#ifdef MODE_UJI
  Serial.printf("[UJI] Upload foto ke backend selesai dalam: %lu ms | %u bytes | HTTP %d\n",
                (unsigned long)g_lastPostMs, (unsigned)totalLen, httpCode);
#endif
  return (httpCode == 200);
}

// ---------------------------------------------------------------------------
// MQTT publish helpers
// ---------------------------------------------------------------------------
static void publish_snapshot_done(const char* session_id, bool success) {
  StaticJsonDocument<192> doc;
  doc["node_id"]    = NODE_ID;
  doc["session_id"] = session_id;
  doc["status"]     = success ? "uploaded" : "failed";
  doc["storage"]    = success ? "backend" : "none";
  char buf[192];
  serializeJson(doc, buf, sizeof(buf));
#ifndef MODE_UJI
  mqtt.publish(TOPIC_SNAPSHOT_DONE, buf);
#else
  mqtt_pub(TOPIC_SNAPSHOT_DONE, buf);
#endif
}

static void publish_dataset_done(const char* session_id, int total_captured) {
  StaticJsonDocument<192> doc;
  doc["node_id"]        = NODE_ID;
  doc["session_id"]     = session_id;
  doc["total_captured"] = total_captured;
  doc["status"]         = "done";
  char buf[192];
  serializeJson(doc, buf, sizeof(buf));
#ifndef MODE_UJI
  mqtt.publish(TOPIC_DATASET_DONE, buf);
#else
  mqtt_pub(TOPIC_DATASET_DONE, buf);
#endif
}

// Hasil agregasi temporal burst appetite (Phase 4B). session_id nullable (kontrak §2.1).
// Node3 TIDAK lagi publish cv/leftover -- deteksi sisa pakan pindah ke backend (ADR-004).
// probs/tau (Phase 7, aditif): P(ikan) mentah per-frame valid + tau firmware saat burst,
// supaya thresholding bisa dikalkulasi ulang di backend tanpa reflash. score/confidence
// tetap dihitung & dikirim (fallback edge bila backend mati).
static void publish_appetite(const char* score, float confidence, const char* session_id,
                              const float* probs, int nProbs, float tau) {
  // Sejak burst panjang (hingga CV_MAX_FRAMES=300), probs TIDAK muat di stack:
  // dokumen ~300x24 B + buffer ~300x12 B = ~11 KB, sedangkan stack TaskAppetite
  // cuma 12 KB. Keduanya dipindah ke heap.
  const size_t docCap = 1024 + (size_t)nProbs * 24;
  const size_t bufCap = 256  + (size_t)nProbs * 12;

  DynamicJsonDocument doc(docCap);
  doc["node_id"]    = NODE_ID;
  doc["score"]      = score;
  doc["confidence"] = confidence;
  if (session_id && strlen(session_id) > 0) doc["session_id"] = session_id;
  JsonArray probsArr = doc.createNestedArray("probs");
  for (int i = 0; i < nProbs; i++) probsArr.add(probs[i]);
  doc["tau"] = tau;

  char* buf = (char*)malloc(bufCap);
  if (!buf) { Serial.println("[MQTT] appetite: alloc buffer gagal"); return; }
  size_t n = serializeJson(doc, buf, bufCap);
  // JANGAN diamkan: PubSubClient mengembalikan false tanpa error bila payload
  // lebih besar dari setBufferSize -- persis mode gagal-senyap yang kita hindari.
#ifndef MODE_UJI
  if (!mqtt.publish(TOPIC_APPETITE, buf)) {
#else
  if (!mqtt_pub(TOPIC_APPETITE, buf)) {
#endif
    Serial.printf("[MQTT] appetite GAGAL publish (%u B, %d probs) -- cek setBufferSize\n",
                  (unsigned)n, nProbs);
  }
  free(buf);
}

// ---------------------------------------------------------------------------
// TaskSnapshot -- Core 0 (camera subsystem works best on Core 0)
// Registered with WDT -- loops every 50ms so WDT resets are frequent
// ---------------------------------------------------------------------------
static void TaskSnapshot(void*) {
  esp_task_wdt_add(NULL);
  bool deferLogged = false;   // agar log "kamera sibuk" tidak membanjiri serial
  for (;;) {
    esp_task_wdt_reset();
    // Take non-blocking: bila kamera dipakai task lain (burst/dataset), request
    // tetap ter-set dan dicoba lagi di iterasi berikut -- tanpa blokir WDT.
    if (g_snapshotRequested && xSemaphoreTake(g_camMutex, 0) != pdTRUE) {
      // Burst appetite memegang kamera 3-5 menit. Permintaan TIDAK hilang, tapi
      // penundaan sepanjang itu terlihat seperti perintah yang menguap kalau tidak
      // dikatakan. Ini jejak diagnosis di serial -- kontrak MQTT tidak diubah.
      if (!deferLogged) {
        deferLogged = true;
        Serial.println("[Snapshot] kamera sibuk (burst/dataset) -- permintaan antre, bisa tertunda beberapa menit");
      }
    } else if (g_snapshotRequested) {
      deferLogged = false;
      g_snapshotRequested = false;
      // Copy session_id to local buffer before async operations
      char sid[32];
      strncpy(sid, g_sessionId, sizeof(sid) - 1);
      sid[sizeof(sid) - 1] = '\0';
#ifdef MODE_UJI
      uint32_t ujiId = g_snapUjiId, tRx = g_snapTrx;
      uint32_t tStart = millis();  // UJI: task mulai menangani perintah
#endif

      // IR LED ON -- hanya jika enabled via cv/control (SRS 6.5)
      if (g_irLedEnabled) {
        digitalWrite(IR_LED_PIN, HIGH);
        vTaskDelay(pdMS_TO_TICKS(200));  // stabilisasi sebelum capture
      }

#ifdef MODE_UJI
      uint32_t tCap = millis();
#endif
      camera_fb_t* fb = camera_capture();
#ifdef MODE_UJI
      uint32_t capMs = millis() - tCap;  // UJI: T_capture murni (tanpa jeda IR 200 ms)
#endif

      // IR LED OFF -- pastikan selalu OFF setelah capture (thermal safety SRS 6.5)
      // Dipanggil tanpa kondisi: harus OFF terlepas dari g_irLedEnabled,
      // upload berhasil/gagal, atau capture berhasil/gagal
      digitalWrite(IR_LED_PIN, LOW);

      if (fb) {
#ifdef MODE_UJI
        size_t jpgLen = fb->len;
        Serial.printf("[UJI] Jepret foto selesai dalam: %lu ms | Ukuran: %u bytes | IR=%d\n",
                      (unsigned long)capMs, (unsigned)jpgLen, g_irLedEnabled ? 1 : 0);
        g_lastPostMs = 0;
#endif
        bool ok = (WiFi.status() == WL_CONNECTED) && upload_snapshot(fb, sid);
        camera_release_frame(fb);
        if (mqtt.connected()) publish_snapshot_done(sid, ok);
        Serial.printf("[Snapshot] upload %s\n", ok ? "OK" : "FAILED");
#ifdef MODE_UJI
        uint32_t tEnd = millis();
        Serial.printf("[UJI] SNAPSHOT antre=%lu ms capture=%lu ms upload=%lu ms total=%lu ms\n",
                      (unsigned long)(tStart - tRx), (unsigned long)capMs,
                      (unsigned long)g_lastPostMs, (unsigned long)(tEnd - tRx));
        char ub[256];
        snprintf(ub, sizeof(ub),
                 "{\"node_id\":\"%s\",\"aksi\":\"SNAPSHOT\",\"uji_id\":%lu,\"session_id\":\"%s\","
                 "\"ok\":%s,\"jpeg_bytes\":%u,\"ir\":%d,\"t_src\":%lu,\"antre_ms\":%lu,"
                 "\"capture_ms\":%lu,\"upload_ms\":%lu,\"t_pub\":%lu}",
                 NODE_ID, (unsigned long)ujiId, sid, ok ? "true" : "false", (unsigned)jpgLen,
                 g_irLedEnabled ? 1 : 0, (unsigned long)tRx, (unsigned long)(tStart - tRx),
                 (unsigned long)capMs, (unsigned long)g_lastPostMs, (unsigned long)millis());
        uji_publish(ub);
#endif
      } else {
        Serial.println("[Snapshot] capture failed");
        if (mqtt.connected()) publish_snapshot_done(sid, false);
      }
      xSemaphoreGive(g_camMutex);
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// ---------------------------------------------------------------------------
// TaskDataset -- Core 0 (camera subsystem, berjalan berdampingan dengan TaskSnapshot)
// Menangani batch collection N foto dengan jeda cooldown IR LED antar-foto
// ---------------------------------------------------------------------------
static void TaskDataset(void*) {
  esp_task_wdt_add(NULL);
  for (;;) {
    esp_task_wdt_reset();
    if (g_datasetRequested && xSemaphoreTake(g_camMutex, 0) == pdTRUE) {
      g_datasetRequested = false;

      // Snapshot local copies dari global state -- aman karena g_datasetRequested
      // hanya di-set oleh MQTT callback (Core 1) dan di-clear oleh task ini (Core 0)
      char sid[64];
      strncpy(sid, g_datasetSessionId, sizeof(sid) - 1);
      sid[sizeof(sid) - 1] = '\0';

      int total     = g_datasetCount;   // total frame yang diminta
      int remaining = total;            // counter mundur
      int captured  = 0;               // frame yang berhasil diupload

      Serial.printf("[Dataset] Starting batch: %d frames, session=%s\n", total, sid);

      while (remaining > 0) {
        esp_task_wdt_reset();

        // -- 1. Aktifkan IR LED jika enabled --
        if (g_irLedEnabled) {
          digitalWrite(IR_LED_PIN, HIGH);
          vTaskDelay(pdMS_TO_TICKS(200));  // stabilisasi
          esp_task_wdt_reset();
        }

        // -- 2. Capture frame --
        camera_fb_t* fb = camera_capture();

        // -- 3. Matikan IR LED SEGERA -- thermal safety SRS 6.5
        // Harus selalu OFF di sini, terlepas dari hasil capture atau upload
        digitalWrite(IR_LED_PIN, LOW);

        // -- 4. Upload & publish snapshot/done --
        if (fb) {
          bool ok = (WiFi.status() == WL_CONNECTED) && upload_snapshot(fb, sid);
          camera_release_frame(fb);
          esp_task_wdt_reset();
          if (mqtt.connected()) {
            publish_snapshot_done(sid, ok);
          }
          if (ok) captured++;
          Serial.printf("[Dataset] Frame %d/%d %s\n",
                        total - remaining + 1, total, ok ? "OK" : "FAILED");
        } else {
          Serial.printf("[Dataset] Frame %d/%d capture FAILED\n",
                        total - remaining + 1, total);
          if (mqtt.connected()) publish_snapshot_done(sid, false);
        }

        // -- 5. Decrement counter --
        remaining--;
        g_datasetCount = remaining;  // update global agar bisa dipantau

        // -- 6. Jeda antar-snapshot untuk IR LED cooldown (hanya jika masih ada sisa) --
        if (remaining > 0) {
          int intervalMs = g_datasetIntervalMs;  // baca sekali, hindari race
          // Bagi jeda ke delay kecil agar WDT tidak expire
          int elapsed = 0;
          while (elapsed < intervalMs) {
            int step = (intervalMs - elapsed > 1000) ? 1000 : (intervalMs - elapsed);
            vTaskDelay(pdMS_TO_TICKS(step));
            esp_task_wdt_reset();
            elapsed += step;
          }
        }
      } // end while remaining

      // -- 7. Publish dataset/done --
      Serial.printf("[Dataset] Batch done: %d/%d frames captured\n", captured, total);
      if (mqtt.connected()) {
        publish_dataset_done(sid, captured);
      }
      xSemaphoreGive(g_camMutex);
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

// ---------------------------------------------------------------------------
// TaskAppetite -- Core 0 (Phase 4B). Burst capture GRAYSCALE + inferensi TFLM.
// Kamera di-reinit JPEG->GRAYSCALE untuk burst, lalu dikembalikan ke JPEG.
// IR LED sengaja TIDAK dinyalakan saat burst (risiko brownout bersama inferensi;
// appetite dicek siang hari saat sesi pakan).
// ---------------------------------------------------------------------------
static void TaskAppetite(void*) {
  esp_task_wdt_add(NULL);
  for (;;) {
    esp_task_wdt_reset();
    if (g_cvRequested && xSemaphoreTake(g_camMutex, 0) == pdTRUE) {
      g_cvRequested = false;

      char sid[64];
      strncpy(sid, g_cvSessionId, sizeof(sid) - 1);
      sid[sizeof(sid) - 1] = '\0';
      int total      = g_cvFrames;
      int intervalMs = g_cvIntervalMs;
#ifdef MODE_UJI
      uint32_t ujiId = g_cvUjiId, tRx = g_cvTrx;
      uint32_t tBurst0 = millis();
      // UJI: akumulator rata-rata per frame (capture, preprocess, invoke)
      uint32_t sumCap = 0, sumPre = 0, sumInv = 0, maxInv = 0, tReinit = 0, tFirstFrame = 0;
      // UJI NF3-01: memori bebas terendah selama burst (diambil saat frame + arena + WiFi aktif)
      uint32_t minHeap = UINT32_MAX, minPsram = UINT32_MAX;
#endif

      Serial.printf("[Appetite] Burst start: %d frames, interval %dms, session=%s\n",
                    total, intervalMs, sid);

      // -- Ganti mode kamera JPEG -> GRAYSCALE --
      // Dua pengerasan setelah kegagalan lapangan 2026-07-29
      // ("sccb-ng: W [5820]=0e fail" -> "Camera probe failed 0xffffffff"):
      //  1. Jeda settle setelah deinit. OV2640 dimatikan lewat PWDN; probe SCCB
      //     yang datang terlalu cepat kadang mengenai sensor yang belum siap.
      //  2. Retry. Jalur pemulihan JPEG di bawah sudah punya 3 percobaan sejak
      //     awal, jalur GRAYSCALE TIDAK punya sama sekali -- jadi satu kedip SCCB
      //     membatalkan seluruh burst 3 menit. Asimetri itulah bug-nya.
      camera_deinit();
      vTaskDelay(pdMS_TO_TICKS(200));
      esp_task_wdt_reset();
      bool grayOk = camera_init_gray();
      for (int r = 0; r < 2 && !grayOk; r++) {
        Serial.printf("[Appetite] GRAYSCALE init gagal, retry %d/2...\n", r + 1);
        camera_deinit();
        vTaskDelay(pdMS_TO_TICKS(500));
        esp_task_wdt_reset();
        grayOk = camera_init_gray();
      }
#ifdef MODE_UJI
      tReinit = millis() - tBurst0;  // UJI: deinit JPEG + init GRAYSCALE
#endif

      int   valid = 0, positive = 0;
      float sumPos = 0.0f, sumAll = 0.0f;
      // -1 supaya frame valid PERTAMA selalu jadi "terbaik": burst tanpa satu pun
      // frame di atas tau tetap menghasilkan gambar bukti, dan justru itu yang
      // dibutuhkan untuk memeriksa apakah "tidak ada ikan" memang benar.
      float bestP = -1.0f;
      g_cvBestLen = 0;

      if (grayOk) {
        for (int i = 0; i < total; i++) {
          esp_task_wdt_reset();
#ifdef MODE_UJI
          uint32_t tCap = millis();
#endif
          camera_fb_t* fb = camera_capture();
#ifdef MODE_UJI
          uint32_t capMs = millis() - tCap;
#endif
          if (fb) {
            float p = cv_infer_gray(fb->buf, fb->width, fb->height);
            esp_task_wdt_reset();  // inferensi ~1068 ms
#ifdef MODE_UJI
            uint32_t fh = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
            uint32_t fp = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
            if (fh < minHeap)  minHeap  = fh;
            if (fp < minPsram) minPsram = fp;
#endif
            if (p >= 0.0f) {
#ifdef MODE_UJI
              if (valid == 0) tFirstFrame = millis() - tRx;  // UJI: perintah -> P(ikan) pertama
              sumCap += capMs; sumPre += g_cv_pre_ms; sumInv += g_cv_invoke_ms;
              if (g_cv_invoke_ms > maxInv) maxInv = g_cv_invoke_ms;
#endif
              g_cvProbs[valid] = p;
              valid++;
              sumAll += p;
              if (p >= CV_PROB_THRESHOLD) { positive++; sumPos += p; }

              if (p > bestP) {
                bestP = p;
                if (!g_cvBestFrame) {
                  g_cvBestFrame = (uint8_t*)heap_caps_malloc(fb->len, MALLOC_CAP_SPIRAM);
                  if (!g_cvBestFrame) Serial.println("[Appetite] PSRAM frame bukti gagal -- burst tetap jalan");
                }
                // Frame GRAYSCALE XGA selalu 786.432 B; cek tetap dipasang supaya
                // perubahan framesize di kemudian hari tidak menimpa buffer lama.
                if (g_cvBestFrame && fb->len <= 1024u * 768u) {
                  memcpy(g_cvBestFrame, fb->buf, fb->len);
                  g_cvBestLen = fb->len;
                  g_cvBestW   = fb->width;
                  g_cvBestH   = fb->height;
                }
              }
            }
            camera_release_frame(fb);  // setelah inferensi DAN salinan frame bukti
          }
          // Jeda antar frame, dipecah agar WDT tak expire (pola TaskDataset)
          if (i < total - 1) {
            int elapsed = 0;
            while (elapsed < intervalMs) {
              int step = (intervalMs - elapsed > 1000) ? 1000 : (intervalMs - elapsed);
              vTaskDelay(pdMS_TO_TICKS(step));
              esp_task_wdt_reset();
              elapsed += step;
            }
          }
        }
      } else {
        Serial.println("[Appetite] GRAYSCALE init failed -- burst dibatalkan");
      }

      // -- Kembalikan kamera ke JPEG (wajib, apa pun hasil burst) --
      camera_deinit();
      vTaskDelay(pdMS_TO_TICKS(200));   // jeda settle, alasan sama seperti di atas
      esp_task_wdt_reset();
      bool jpegOk = camera_init();
      for (int r = 0; r < 3 && !jpegOk; r++) {
        Serial.printf("[Appetite] JPEG re-init gagal, retry %d/3...\n", r + 1);
        vTaskDelay(pdMS_TO_TICKS(500));
        esp_task_wdt_reset();
        jpegOk = camera_init();
      }
      xSemaphoreGive(g_camMutex);

      // -- Agregasi temporal (SPEC §8.2): freq = #frame P>=tau / N_valid --
      if (valid > 0) {
        float freq = (float)positive / valid;
        const char* score = (freq >= CV_FREQ_HIGH) ? "TINGGI"
                          : (freq >= CV_FREQ_MED)  ? "SEDANG" : "RENDAH";
        // confidence: rata-rata P(ikan) frame positif; bila tak ada frame positif,
        // keyakinan "tidak ada ikan" = 1 - rata-rata P seluruh frame
        float conf = (positive > 0) ? (sumPos / positive) : (1.0f - sumAll / valid);
        Serial.printf("[Appetite] freq=%.2f (%d/%d) score=%s conf=%.3f\n",
                      freq, positive, valid, score, conf);
        if (mqtt.connected()) publish_appetite(score, conf, sid, g_cvProbs, valid, CV_PROB_THRESHOLD);
#ifdef MODE_UJI
        // UJI: ringkasan burst. "total" = perintah tiba -> skor appetite terkirim.
        uint32_t tDone = millis();
        Serial.printf("[UJI] APPETITE %d frame | reinit=%lu ms | rata2 capture=%lu preprocess=%lu "
                      "invoke=%lu (maks %lu) ms | frame1=%lu ms | total=%lu ms | skor=%s | heap_min=%lu psram_min=%lu\n",
                      valid, (unsigned long)tReinit, (unsigned long)(sumCap / valid),
                      (unsigned long)(sumPre / valid), (unsigned long)(sumInv / valid),
                      (unsigned long)maxInv, (unsigned long)tFirstFrame,
                      (unsigned long)(tDone - tRx), score, (unsigned long)minHeap, (unsigned long)minPsram);
        char ub[640];
        snprintf(ub, sizeof(ub),
                 "{\"node_id\":\"%s\",\"aksi\":\"APPETITE\",\"uji_id\":%lu,\"frames\":%d,"
                 "\"score\":\"%s\",\"t_src\":%lu,\"antre_ms\":%lu,\"reinit_ms\":%lu,"
                 "\"capture_avg_ms\":%lu,\"preprocess_avg_ms\":%lu,\"invoke_avg_ms\":%lu,"
                 "\"invoke_max_ms\":%lu,\"first_frame_ms\":%lu,\"total_ms\":%lu,\"t_pub\":%lu,"
                 "\"heap_min\":%lu,\"psram_min\":%lu,\"heap_total\":%lu,\"psram_total\":%lu,"
                 "\"heap_wm\":%lu,\"psram_wm\":%lu,\"uptime_s\":%lu}",
                 NODE_ID, (unsigned long)ujiId, valid, score, (unsigned long)tRx,
                 (unsigned long)(tBurst0 - tRx), (unsigned long)tReinit,
                 (unsigned long)(sumCap / valid), (unsigned long)(sumPre / valid),
                 (unsigned long)(sumInv / valid), (unsigned long)maxInv,
                 (unsigned long)tFirstFrame, (unsigned long)(tDone - tRx), (unsigned long)millis(),
                 (unsigned long)minHeap, (unsigned long)minPsram,
                 (unsigned long)heap_caps_get_total_size(MALLOC_CAP_INTERNAL),
                 (unsigned long)heap_caps_get_total_size(MALLOC_CAP_SPIRAM),
                 (unsigned long)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL),
                 (unsigned long)heap_caps_get_minimum_free_size(MALLOC_CAP_SPIRAM),
                 (unsigned long)(millis() / 1000));
        uji_publish(ub);
#endif
      } else {
        // Tidak publish apa-apa: orkestrator backend punya timeout + fallback leftover
        Serial.println("[Appetite] 0 frame valid -- tidak publish");
      }

      // -- Frame bukti, SETELAH publish appetite --
      // Urutannya disengaja: hasil skor sampai ke orkestrator dulu supaya sesi
      // pakan tidak menunggu encode+unggah. Gambar ini hanya untuk manusia
      // (melabeli ground truth di tab Kalibrasi), bukan untuk model.
      if (g_cvBestLen > 0 && WiFi.status() == WL_CONNECTED) {
        uint8_t* jpg    = NULL;
        size_t   jpgLen = 0;
        uint32_t t0 = millis();
        bool ok = fmt2jpg(g_cvBestFrame, g_cvBestLen, g_cvBestW, g_cvBestH,
                          PIXFORMAT_GRAYSCALE, CV_EVIDENCE_JPEG_QUALITY, &jpg, &jpgLen);
        esp_task_wdt_reset();  // encode terukur ~382 ms di q=80

        if (!ok) {
          Serial.printf("[Appetite] encode frame bukti gagal (%lu ms)\n",
                        (unsigned long)(millis() - t0));
        } else if (jpgLen >= CV_EVIDENCE_MAX_BYTES) {
          // Buffer keluaran fmt2jpg mentok 128 KB -> JPEG-nya terpotong dan rusak.
          // Lebih baik tidak mengirim apa-apa daripada mengirim gambar cacat yang
          // dikira orang sebagai bukti sah. Turunkan CV_EVIDENCE_JPEG_QUALITY.
          Serial.printf("[Appetite] frame bukti TERPOTONG di %u B -- dibuang, turunkan CV_EVIDENCE_JPEG_QUALITY\n",
                        (unsigned)jpgLen);
          free(jpg);
        } else {
          // upload_snapshot() hanya membaca ->buf dan ->len, jadi camera_fb_t
          // tiruan sudah cukup dan kita tidak perlu menduplikasi kode multipart.
          camera_fb_t evfb = {};
          evfb.buf    = jpg;
          evfb.len    = jpgLen;
          evfb.width  = g_cvBestW;
          evfb.height = g_cvBestH;
          evfb.format = PIXFORMAT_JPEG;
          Serial.printf("[Appetite] frame bukti P(ikan)=%.3f encode=%lu ms jpeg=%u B\n",
                        bestP, (unsigned long)(millis() - t0), (unsigned)jpgLen);
          upload_snapshot(&evfb, sid);
          free(jpg);
        }
        esp_task_wdt_reset();
      }

      // Tanpa mode JPEG, SEMUA snapshot & dataset berikutnya gagal tanpa sebab yang
      // terlihat sampai board di-reboot manual -- itu gagal-senyap yang paling mahal
      // di lapangan. Restart DI SINI, setelah skor appetite dan frame bukti terkirim,
      // supaya hasil burst 3 menit tidak ikut hilang.
      if (!jpegOk) {
        Serial.println("[Appetite] FATAL: kamera gagal kembali ke mode JPEG -- restart board");
        Serial.flush();
        ESP.restart();
      }
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

// ---------------------------------------------------------------------------
// TaskMQTT -- Core 1
// Separate reconnect timers for WiFi and MQTT (SRS constraint)
// ---------------------------------------------------------------------------
static void TaskMQTT(void*) {
  esp_task_wdt_add(NULL);
  TickType_t lastHeartbeat     = xTaskGetTickCount();
  TickType_t lastWifiReconnect = xTaskGetTickCount();
  TickType_t lastMqttReconnect = xTaskGetTickCount();
  for (;;) {
#ifdef MODE_UJI
    if (g_wifiOffReq) {
      g_wifiOffReq   = false;
      g_wifiOffUntil = millis() + g_wifiOffMs;
      Serial.printf("[UJI] WIFI_OFF %lu s (t=%lu)\n", (unsigned long)(g_wifiOffMs / 1000), (unsigned long)millis());
      WiFi.disconnect(true);   // sengaja tanpa mqtt.disconnect(): broker harus mengira putus mendadak
    }
    if (g_wifiOffUntil) {
      if ((int32_t)(millis() - g_wifiOffUntil) < 0) { esp_task_wdt_reset(); vTaskDelay(pdMS_TO_TICKS(200)); continue; }
      Serial.printf("[UJI] WIFI_ON (t=%lu)\n", (unsigned long)millis());
      g_wifiOffUntil = 0;
      lastWifiReconnect = 0;
    }
#endif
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
    if (xTaskGetTickCount() - lastHeartbeat >= pdMS_TO_TICKS(HEARTBEAT_INTERVAL)) {
      // No periodic telemetry topic for Node 3 -- appetite/leftover are only
      // published in response to snapshot commands, not on a heartbeat schedule
      lastHeartbeat = xTaskGetTickCount();
    }
#ifdef MODE_UJI
    // Salinan Serial (serial_mqtt.h). Maks 20 baris/putaran.
    char lb[256];
    for (int i = 0; i < 20 && mqtt.connected() && Serial.popLine(lb, sizeof(lb)); i++)
      mqtt_pub(TOPIC_LOG, lb);
#endif
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

// ---------------------------------------------------------------------------
// setup / loop
// ---------------------------------------------------------------------------
#if BENCH_FMT2JPG
// ---------------------------------------------------------------------------
// Benchmark sekali-jalan: berapa lama frame XGA GRAYSCALE (786.432 B) dikodekan
// jadi JPEG q10, dan berapa besar hasilnya? Ini menentukan apakah "unggah satu
// frame bukti" layak ditempel di akhir burst appetite.
//
// Dijalankan SETELAH cv_model_init() supaya arena TFLM 400 KB sudah menempati
// PSRAM -- tekanan alokasinya realistis, bukan kondisi PSRAM kosong.
// Dijalankan SEBELUM esp_task_wdt_add(NULL) supaya encode yang lambat tidak
// memicu panic WDT saat mengukur.
// ---------------------------------------------------------------------------
static void bench_fmt2jpg() {
  Serial.printf("[Bench] fmt2jpg XGA GRAYSCALE -> JPEG q%d; PSRAM bebas awal %u B\n",
                JPEG_QUALITY, (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));

  camera_deinit();
  if (!camera_init_gray()) {
    Serial.println("[Bench] GRAYSCALE init gagal -- benchmark dilewati");
    camera_init();
    return;
  }

  // Sweep quality atas SATU frame yang sama -- membandingkan apel dengan apel.
  // Tujuannya menentukan arah skala `quality` di frame2jpg, yang TIDAK
  // dijamin sama dengan cfg.jpeg_quality milik esp_camera:
  //   - skala sensor OV2640 : 0-63,  makin KECIL makin bagus
  //   - skala encoder jpge  : 1-100, makin BESAR makin bagus
  // Kalau ukuran NAIK seiring angka -> skala jpge (10 = sangat buruk, salah).
  // Kalau ukuran TURUN seiring angka -> skala sensor (10 = bagus, benar).
  // Pembanding: JPEG XGA warna dari sensor pada set_quality(10) = ~85 KB.
  const uint8_t qs[] = {10, 20, 40, 63, 80, 95};

  camera_fb_t* fb = camera_capture();
  if (!fb) {
    Serial.println("[Bench] capture gagal -- sweep dilewati");
  } else {
    for (unsigned i = 0; i < sizeof(qs) / sizeof(qs[0]); i++) {
      uint8_t* jpg    = NULL;
      size_t   jpgLen = 0;
      uint32_t t0 = millis();
      bool ok = frame2jpg(fb, qs[i], &jpg, &jpgLen);
      uint32_t dt = millis() - t0;

      if (ok) {
        Serial.printf("[Bench] q=%-3u encode=%lu ms jpeg=%u B PSRAM_bebas=%u B\n",
                      qs[i], (unsigned long)dt, (unsigned)jpgLen,
                      (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
        free(jpg);   // WAJIB: fmt2jpg mengalokasikan, pemanggil yang membebaskan
      } else {
        Serial.printf("[Bench] q=%-3u GAGAL setelah %lu ms (alokasi keluaran?)\n",
                      qs[i], (unsigned long)dt);
      }
    }
    camera_release_frame(fb);   // baru dilepas setelah SEMUA encode selesai
  }

  camera_deinit();
  camera_init();
  Serial.println("[Bench] selesai -- kamera kembali ke XGA JPEG");
}
#endif

void setup() {
  Serial.begin(115200);
  Serial.println("\n[Node3] SiNila Edge Vision Node booting...");
#ifdef MODE_UJI
  // Uji meja: esp_reset_reason_t (1=POWERON 3=SW 4=PANIC 5=INT_WDT 6=TASK_WDT 9=BROWNOUT).
  Serial.printf("[UJI] reset reason: %d\n", (int)esp_reset_reason());
  Serial.printf("[UJI] CPU %lu MHz, XTAL %lu MHz\n", (unsigned long)getCpuFrequencyMhz(), (unsigned long)getXtalFrequencyMhz());
  Serial.println("[UJI] Firmware PENGUJIAN node3 -- ringkasan waktu ke " TOPIC_UJI);
#endif

  // IR LED must be LOW at boot -- ensure safe state before camera init
  pinMode(IR_LED_PIN, OUTPUT);
  digitalWrite(IR_LED_PIN, LOW);

  if (!camera_init()) {
    Serial.println("[Node3] FATAL: Camera init failed");
    while (true) delay(1000);
  }

  // Model TFLM (Phase 4B) -- gagal init bukan fatal: snapshot/dataset tetap jalan,
  // burst appetite akan menghasilkan 0 frame valid (tidak publish).
  if (!cv_model_init()) {
    Serial.println("[Node3] WARNING: CV model init failed -- appetite nonaktif");
  }

#if BENCH_FMT2JPG
  bench_fmt2jpg();
#endif

  g_camMutex = xSemaphoreCreateMutex();
#ifdef MODE_UJI
  g_pubMutex = xSemaphoreCreateMutex();
#endif

  // Configure Watchdog - Use reconfigure if init fails or ignore error
  esp_task_wdt_config_t wdt_config = {
    .timeout_ms     = 15000,
    .idle_core_mask = 0,
    .trigger_panic  = true,
  };
  esp_err_t err = esp_task_wdt_init(&wdt_config);
  if (err != ESP_OK) {
    esp_task_wdt_reconfigure(&wdt_config);
  }
  esp_task_wdt_add(NULL);

  wifi_connect();
  mqtt_connect();

  // TaskSnapshot & TaskDataset on Core 0 (camera subsystem), TaskMQTT on Core 1
  // TaskDataset priority lebih rendah dari TaskSnapshot agar single-shot
  // tidak tertunda oleh batch yang sedang berjalan
  xTaskCreatePinnedToCore(TaskSnapshot, "Snapshot", 8192,  NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(TaskDataset,  "Dataset",  8192,  NULL, 1, NULL, 0);
  xTaskCreatePinnedToCore(TaskAppetite, "Appetite", 12288, NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(TaskMQTT,     "MQTT",     4096,  NULL, 3, NULL, 1);

  esp_task_wdt_delete(NULL);
  Serial.println("[Node3] FreeRTOS tasks started");
}

void loop() { vTaskDelete(NULL); }
