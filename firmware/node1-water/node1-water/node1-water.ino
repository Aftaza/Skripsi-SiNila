// MODE_UJI (config.h) menambahkan pewaktu uji meja Bab 6: jejak millis() perintah MQTT -> relay
// dan sensor -> relay, baris serial "[UJI] ...", publish ke TOPIC_UJI (dibaca
// firmware/pengujian/uji-alat.ts), dan salinan Serial ke MQTT. Logika kontrol tidak berubah;
// pada MODE_UJI ADS1115 tidak dibaca (lihat ads_manager.h). Panduan: docs/uji-meja-alat.md.
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>
#include <Wire.h>
#include "config.h"
#include "ads_manager.h"
#include "sensors.h"
#include "actuators.h"

#ifdef MODE_UJI
#define TOPIC_UJI "sinila/test/node1/uji"   // topik uji, di luar kontrak produksi
#define TOPIC_LOG "sinila/test/node1/log"   // salinan Serial (serial_mqtt.h)

// Satu event = satu perubahan relay. Tipe di atas fungsi pertama (aturan prototipe .ino).
struct UjiEvent {
  char     aksi[14];   // KURAS_BUKA / KURAS_TUTUP / ISI_BUKA / ISI_TUTUP / SIFON_BUKA
  char     src;        // M=perintah MQTT, S=sequence auto-drain, I=interlock batas
  uint32_t uji_id;     // dari payload "uji_id" (0 bila tidak ada)
  uint32_t t_src;      // millis() pemicu: pesan MQTT tiba / sensor selesai dibaca
  uint32_t t_act;      // millis() setelah digitalWrite relay
  float    level;      // level air (cm) yang dipakai saat keputusan
  float    target;     // batas yang dituju (cm), -1 bila tidak relevan
};
static QueueHandle_t g_ujiQueue;
static uint32_t      g_drain_uji_id = 0;  // id & waktu tiba perintah auto_drain:true
static uint32_t      g_drain_t_rx   = 0;

#endif
// Global State
static SensorData        g_data;
static SemaphoreHandle_t g_dataMutex;
static QueueHandle_t     g_actuatorQueue;

static char  g_mode[8]      = "MANUAL";
static float g_batas_atas   = DEFAULT_BATAS_ATAS;
static float g_batas_bawah  = DEFAULT_BATAS_BAWAH;
static float g_batas_nh3    = DEFAULT_BATAS_NH3;
static int   g_batas_kotor  = DEFAULT_BATAS_KOTOR;
static int   g_batas_bersih = DEFAULT_BATAS_BERSIH;

// ── Pengurasan otomatis kuras→isi (Phase 8) ─────────────────────────────────
// State machine dipicu auto_drain:true (hanya bila g_mode=="AUTO"). Semua
// bacaan/tulisan g_drain_seq & g_drain_phase_start_ms dilindungi g_dataMutex —
// ditulis dari TaskSensor (tick logic) DAN on_mqtt_message (start/cancel).
enum DrainSeq { SEQ_IDLE, SEQ_DRAINING, SEQ_FILLING, SEQ_ABORTED };
static DrainSeq      g_drain_seq            = SEQ_IDLE;
static unsigned long g_drain_phase_start_ms = 0;
static unsigned long g_timeout_isi_ms       = DEFAULT_TIMEOUT_ISI_MS;
static unsigned long g_timeout_kuras_ms     = DEFAULT_TIMEOUT_KURAS_MS;

// JANGAN pindahkan kedua struct ini ke bawah fungsi mana pun di file .ino.
// Arduino menyisipkan prototipe otomatis untuk SEMUA fungsi sketch tepat di
// baris definisi fungsi PERTAMA. Kalau tipe didefinisikan setelah titik itu,
// prototipe drain_seq_step() menyebut tipe yang belum ada dan kompilasi gagal
// dengan "'DrainSeqOutputs' does not name a type" — menunjuk baris yang
// sebenarnya benar. Tipe dulu, fungsi belakangan.
struct DrainSeqInputs {
  bool          level_valid;
  float         level;
  float         batas_atas;
  float         batas_bawah;
  unsigned long elapsed_ms;
  unsigned long timeout_kuras_ms;
  unsigned long timeout_isi_ms;
};

struct DrainSeqOutputs {
  DrainSeq next_state;
  bool     valve_isi_open;
  bool     valve_kuras_open;
};

static const char* drain_seq_name(DrainSeq s) {
  switch (s) {
    case SEQ_IDLE:     return "IDLE";
    case SEQ_DRAINING: return "DRAINING";
    case SEQ_FILLING:  return "FILLING";
    case SEQ_ABORTED:  return "ABORTED";
  }
  return "?";
}

// Fungsi MURNI — tanpa akses hardware/mutex/global, supaya bisa dites tanpa
// board (lihat drain_seq_selfcheck()). Satu tick = satu panggilan. Level
// tidak valid TIDAK PERNAH memenuhi kondisi batas (root cause AUDIT Firmware:
// sensor mati dulu terbaca sebagai "kolam kosong"/"kolam penuh").
static DrainSeqOutputs drain_seq_step(DrainSeq state, const DrainSeqInputs& in) {
  DrainSeqOutputs out = { state, false, false };
  switch (state) {
    case SEQ_DRAINING:
      out.valve_kuras_open = true;
      if (in.level_valid && in.level <= in.batas_bawah) {
        out.next_state       = SEQ_FILLING;
        out.valve_kuras_open = false; // tutup dulu tick ini; ISI dibuka tick berikutnya
      } else if (in.elapsed_ms >= in.timeout_kuras_ms) {
        // Timeout kuras punya DUA arti yang berbeda — jangan disamakan:
        //   level TIDAK valid → sensor mati. Ini justru kasus yang fallback timer
        //     ini dibuat untuk menanganinya: lanjut ke pengisian, juga bertimer.
        //   level VALID tapi tak pernah capai batas_bawah → air tidak benar-benar
        //     keluar (valve macet / pipa buntu). Mengisi di sini = meluap, karena
        //     tak ada volume yang terkuras. Berhenti, minta tindakan manual.
        // Keselamatan jalur sensor-mati bertumpu pada anggaran volume, bukan sensor:
        // laju_isi × timeout_isi HARUS <= laju_kuras × timeout_kuras. Ukur laju
        // sungguhan di lapangan lalu setel kedua timeout dari dashboard.
        out.next_state       = in.level_valid ? SEQ_ABORTED : SEQ_FILLING;
        out.valve_kuras_open = false;
      }
      break;
    case SEQ_FILLING:
      out.valve_isi_open = true;
      if (in.level_valid && in.level >= in.batas_atas) {
        out.next_state     = SEQ_IDLE;
        out.valve_isi_open = false;
      } else if (in.elapsed_ms >= in.timeout_isi_ms) {
        out.next_state     = SEQ_ABORTED;
        out.valve_isi_open = false;
      }
      break;
    case SEQ_IDLE:
    case SEQ_ABORTED:
    default:
      break; // valve tetap tertutup; keluar hanya via perintah eksplisit (auto_drain:true)
  }
  return out;
}

// Cek runnable saat boot — tanpa hardware. Menjalankan drain_seq_step() dengan
// level palsu untuk 4 kasus kunci (docs/PLAN ... Phase 8 §4 W-FW) dan mencetak
// PASS/FAIL per kasus. Batas & timeout dipilih meniru default config.h.
static void drain_seq_selfcheck() {
  bool all_pass = true;
  DrainSeqOutputs out;

  // (a) kuras capai batas_bawah → lanjut FILLING
  out = drain_seq_step(SEQ_DRAINING, DrainSeqInputs{ true, 40.0f, 59.0f, 50.0f, 1000UL, 1800000UL, 3600000UL });
  bool pass_a = (out.next_state == SEQ_FILLING);
  Serial.printf("[SELFCHECK] (a) kuras capai batas_bawah -> FILLING: %s\n", pass_a ? "PASS" : "FAIL");
  all_pass = all_pass && pass_a;

  // (b) kuras kena timeout → ABORTED, BUKAN FILLING (level masih di atas batas_bawah)
  out = drain_seq_step(SEQ_DRAINING, DrainSeqInputs{ true, 55.0f, 59.0f, 50.0f, 1800000UL, 1800000UL, 3600000UL });
  bool pass_b = (out.next_state == SEQ_ABORTED);
  Serial.printf("[SELFCHECK] (b) kuras timeout -> ABORTED (bukan FILLING): %s\n", pass_b ? "PASS" : "FAIL");
  all_pass = all_pass && pass_b;

  // (c) level tidak valid → target tidak pernah tercapai (tetap DRAINING, walau level<=batas_bawah)
  out = drain_seq_step(SEQ_DRAINING, DrainSeqInputs{ false, 10.0f, 59.0f, 50.0f, 1000UL, 1800000UL, 3600000UL });
  bool pass_c = (out.next_state == SEQ_DRAINING);
  Serial.printf("[SELFCHECK] (c) level tidak valid -> tetap DRAINING (target tak tercapai): %s\n", pass_c ? "PASS" : "FAIL");
  all_pass = all_pass && pass_c;

  // (d) isi capai batas_atas → IDLE
  out = drain_seq_step(SEQ_FILLING, DrainSeqInputs{ true, 60.0f, 59.0f, 50.0f, 1000UL, 1800000UL, 3600000UL });
  bool pass_d = (out.next_state == SEQ_IDLE);
  Serial.printf("[SELFCHECK] (d) isi capai batas_atas -> IDLE: %s\n", pass_d ? "PASS" : "FAIL");
  all_pass = all_pass && pass_d;

  // (e) sensor MATI + kuras timeout → FILLING, bukan ABORTED. Inilah fallback timer
  //     yang diminta user: timeout menggantikan sensor, bukan menghentikan siklus.
  //     Bandingkan dengan (b) di atas — input sama persis kecuali level_valid.
  out = drain_seq_step(SEQ_DRAINING, DrainSeqInputs{ false, 55.0f, 59.0f, 50.0f, 1800000UL, 1800000UL, 3600000UL });
  bool pass_e = (out.next_state == SEQ_FILLING);
  Serial.printf("[SELFCHECK] (e) sensor mati + kuras timeout -> FILLING (fallback timer): %s\n", pass_e ? "PASS" : "FAIL");
  all_pass = all_pass && pass_e;

  Serial.printf("[SELFCHECK] Drain sequence state machine: %s\n", all_pass ? "ALL PASS" : "SOME FAILED");
}

// Dipanggil oleh safety backstop (stall detector / plafon absolut) saat mereka
// force-close sebuah valve. Tanpa ini, sequence yang sedang DRAINING/FILLING
// akan tetap "mengira" valve-nya terbuka dan mencoba membukanya lagi tick
// berikutnya — persis melawan backstop yang baru saja menutupnya paksa.
static void abort_drain_seq_if_active() {
  xSemaphoreTake(g_dataMutex, portMAX_DELAY);
  if (g_drain_seq == SEQ_DRAINING || g_drain_seq == SEQ_FILLING) {
    g_drain_seq = SEQ_ABORTED;
    Serial.println("[DRAIN] Sequence dibatalkan paksa oleh safety backstop (stall/plafon)");
  }
  xSemaphoreGive(g_dataMutex);
}

// Calibration state (partial update friendly — accumulate, lalu push ke sensors_calibrate)
static CalibrationData g_calib = {
  PH_V4, PH_V7, PH_V10, MQ135_R0, MQ135_RL_KOHM, TINGGI_SENSOR,
  MQ135_REG_A, MQ135_REG_B, MQ135_WARMUP_MS
};

// ── Sampling state (owned by TaskSampling) ──────────────────────────────────
static float         g_last_ph_value    = 7.0f;
static float         g_last_ph_voltage  = 0.0f;
static bool          g_last_ph_settled  = false;
static unsigned long g_last_ph_sample_ms = 0;

struct SamplingCfg {
  unsigned long rinse_ms    = SAMPLE_RINSE_MS;
  unsigned long fill_ms     = SAMPLE_FILL_MS;
  unsigned long settle_ms   = SAMPLE_SETTLE_MS;
  unsigned long read_max_ms = SAMPLE_READ_MAX_MS;
  unsigned long drain_ms    = SAMPLE_DRAIN_MS;
  unsigned long interval_ms = SAMPLE_INTERVAL_MS;
};
static SamplingCfg g_sampling_cfg;

static bool          g_sampling_manual   = false;
static bool          g_manual_pump_fill  = false;
static bool          g_manual_pump_drain = false;
static unsigned long g_manual_pump_on_ms = 0;

static char g_sampling_state[8] = "IDLE";

#ifndef MODE_UJI
struct ValveCmd { bool open_isi; bool open_kuras; };
#else
// Field setelah open_kuras = jejak pengujian; inisialisasi {a, b} membuatnya nol.
struct ValveCmd {
  bool open_isi; bool open_kuras;
  char src; uint32_t uji_id; uint32_t t_src; float level; float target;
};
#endif

static WiFiClient   wifiClient;
static PubSubClient mqtt(wifiClient);

static void on_mqtt_message(char* topic, byte* payload, unsigned int len) {
#ifdef MODE_UJI
  uint32_t t_rx = millis();  // UJI: pesan tiba di node, sebelum parsing
#endif
  StaticJsonDocument<512> doc;
  if (deserializeJson(doc, payload, len) != DeserializationError::Ok) return;

  xSemaphoreTake(g_dataMutex, portMAX_DELAY);

  if (strcmp(topic, TOPIC_VALVE_CMD) == 0) {
#ifndef MODE_UJI
    ValveCmd cmd = { doc["open_isi"] | false, doc["open_kuras"] | false };
#else
    uint32_t uji_id = doc["uji_id"] | 0u;
    Serial.printf("[UJI] RX valve/command id=%lu t=%lu\n", (unsigned long)uji_id, (unsigned long)t_rx);
    ValveCmd cmd = { doc["open_isi"] | false, doc["open_kuras"] | false,
                     'M', uji_id, t_rx, g_data.water_level, -1.0f };
#endif
    // F-13: queue full → command silently dropped. Telemetry reports real
    // valve state within TELEMETRY_INTERVAL, so no MQTT ack is added here.
    if (xQueueSend(g_actuatorQueue, &cmd, 0) != pdTRUE)
      Serial.println("[ACT] Queue penuh — perintah valve di-drop");

    // auto_drain: pemicu/pembatal sequence kuras→isi (Phase 8). Field opsional —
    // hanya diproses bila hadir, tidak mengganggu perintah open_isi/open_kuras biasa.
    if (doc.containsKey("auto_drain")) {
      bool auto_drain = doc["auto_drain"];
      if (auto_drain) {
        // D2/rule 5: hanya dihormati di AUTO. MANUAL tidak dapat interlock
        // otomatis penuh dari sequence ini — tolak + log alasannya, jangan diam.
        if (strcmp(g_mode, "AUTO") == 0) {
          g_drain_seq            = SEQ_DRAINING;
          g_drain_phase_start_ms = millis();
#ifdef MODE_UJI
          g_drain_uji_id         = uji_id;
          g_drain_t_rx           = t_rx;
#endif
          Serial.println("[DRAIN] auto_drain=true diterima (mode AUTO) — mulai SEQ_DRAINING");
        } else {
          Serial.println("[DRAIN] auto_drain=true ditolak — mode bukan AUTO (MANUAL tidak diizinkan)");
        }
      } else {
        g_drain_seq = SEQ_IDLE;
        ValveCmd stop = { false, false };
        xQueueSend(g_actuatorQueue, &stop, 0);
        Serial.println("[DRAIN] auto_drain=false — sequence dibatalkan, valve ditutup");
      }
    }

  } else if (strcmp(topic, TOPIC_MODE_CMD) == 0) {
    const char* m = doc["mode"] | "";
    // Hanya terima dua nilai yang sah. Tanpa validasi, string asing tersalin
    // apa adanya lalu strcmp(...,"AUTO") gagal → diam-diam berperilaku MANUAL,
    // yaitu KEHILANGAN interlock keselamatan tanpa jejak. Mode lama dipertahankan.
    if (strcmp(m, "AUTO") == 0 || strcmp(m, "MANUAL") == 0) {
      strncpy(g_mode, m, sizeof(g_mode)-1);
      g_mode[sizeof(g_mode)-1] = '\0';
    } else {
      Serial.printf("[MODE] Nilai tidak sah '%s' — dipertahankan di %s\n", m, g_mode);
    }

  } else if (strcmp(topic, TOPIC_THRESHOLD_CMD) == 0) {
    if (doc.containsKey("batas_atas"))   g_batas_atas   = doc["batas_atas"];
    if (doc.containsKey("batas_bawah"))  g_batas_bawah  = doc["batas_bawah"];
    if (doc.containsKey("batas_nh3"))    g_batas_nh3    = doc["batas_nh3"];
    if (doc.containsKey("batas_kotor"))  g_batas_kotor  = doc["batas_kotor"];
    if (doc.containsKey("batas_bersih")) g_batas_bersih = doc["batas_bersih"];
    if (doc.containsKey("timeout_isi_ms"))   g_timeout_isi_ms   = doc["timeout_isi_ms"].as<unsigned long>();
    if (doc.containsKey("timeout_kuras_ms")) g_timeout_kuras_ms = doc["timeout_kuras_ms"].as<unsigned long>();

  } else if (strcmp(topic, TOPIC_CALIBRATION_CMD) == 0) {
    if (doc.containsKey("ph_v4"))           g_calib.ph_v4          = doc["ph_v4"];
    if (doc.containsKey("ph_v7"))           g_calib.ph_v7          = doc["ph_v7"];
    if (doc.containsKey("ph_v10"))          g_calib.ph_v10         = doc["ph_v10"];
    if (doc.containsKey("mq135_r0"))        g_calib.mq135_r0       = doc["mq135_r0"];
    if (doc.containsKey("mq135_rl"))        g_calib.mq135_rl       = doc["mq135_rl"];
    if (doc.containsKey("tinggi_sensor"))   g_calib.tinggi_sensor  = doc["tinggi_sensor"];
    if (doc.containsKey("mq135_reg_a"))     g_calib.mq135_reg_a    = doc["mq135_reg_a"];
    if (doc.containsKey("mq135_reg_b"))     g_calib.mq135_reg_b    = doc["mq135_reg_b"];
    if (doc.containsKey("mq135_warmup_ms")) g_calib.mq135_warmup_ms = doc["mq135_warmup_ms"].as<unsigned long>();
    sensors_calibrate(g_calib);

  } else if (strcmp(topic, TOPIC_SAMPLING_CMD) == 0) {
    if (doc.containsKey("samples_per_day")) {
      unsigned long samples = doc["samples_per_day"].as<unsigned long>();
      if (samples < 1) samples = 1;
      unsigned long iv = 86400000UL / samples;
      if (iv < SAMPLE_INTERVAL_MIN_MS) iv = SAMPLE_INTERVAL_MIN_MS;
      g_sampling_cfg.interval_ms = iv;
    }
    if (doc.containsKey("rinse_ms"))    g_sampling_cfg.rinse_ms    = doc["rinse_ms"].as<unsigned long>();
    if (doc.containsKey("fill_ms"))     g_sampling_cfg.fill_ms     = doc["fill_ms"].as<unsigned long>();
    if (doc.containsKey("settle_ms"))   g_sampling_cfg.settle_ms   = doc["settle_ms"].as<unsigned long>();
    if (doc.containsKey("read_max_ms")) g_sampling_cfg.read_max_ms = doc["read_max_ms"].as<unsigned long>();
    if (doc.containsKey("drain_ms"))    g_sampling_cfg.drain_ms    = doc["drain_ms"].as<unsigned long>();

  } else if (strcmp(topic, TOPIC_PUMP_CMD) == 0) {
    if (doc.containsKey("resume") && doc["resume"].as<bool>()) {
      g_sampling_manual   = false;
      g_manual_pump_fill  = false;
      g_manual_pump_drain = false;
    } else {
      g_sampling_manual   = true;
      const char* pump = doc["pump"] | "";
      bool on = doc["on"] | false;
      // F-07: only arm the safety timeout on an off->on transition, not on
      // every repeated command — otherwise repeated/polled commands push the
      // dry-run timeout forward forever.
      if (strcmp(pump, "fill") == 0) {
        if (on && !g_manual_pump_fill) g_manual_pump_on_ms = millis();
        g_manual_pump_fill  = on;
        if (on) g_manual_pump_drain = false;
      } else if (strcmp(pump, "drain") == 0) {
        if (on && !g_manual_pump_drain) g_manual_pump_on_ms = millis();
        g_manual_pump_drain = on;
        if (on) g_manual_pump_fill = false;
      }
    }
  }

  xSemaphoreGive(g_dataMutex);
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
  if (WiFi.status() == WL_CONNECTED)
    Serial.printf("[WiFi] Connected: %s\n", WiFi.localIP().toString().c_str());
  else
    Serial.println("[WiFi] Connection Failed");
}

// F-01: AND all subscribe results — a partial subscribe must be treated as a
// failed connect, not a silent success.
static bool mqtt_subscribe_all() {
  return mqtt.subscribe(TOPIC_VALVE_CMD,       1)
      && mqtt.subscribe(TOPIC_MODE_CMD,        1)
      && mqtt.subscribe(TOPIC_THRESHOLD_CMD,   1)
      && mqtt.subscribe(TOPIC_CALIBRATION_CMD, 1)
      && mqtt.subscribe(TOPIC_SAMPLING_CMD,    1)
      && mqtt.subscribe(TOPIC_PUMP_CMD,        1);
}

static void mqtt_connect() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;
  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setCallback(on_mqtt_message);
  mqtt.setBufferSize(2048);
  // F-12: stable client ID — a fresh ID every reconnect lets the old
  // session's retained LWT "offline" land after the new session's "online".
  String cid = String("sinila-") + NODE_ID;
  if (mqtt.connect(cid.c_str(), nullptr, nullptr, TOPIC_STATUS, 1, true, "offline")) {
    if (!mqtt_subscribe_all()) {
      Serial.println("[MQTT] Subscribe gagal — putus paksa, retry siklus berikutnya");
      mqtt.disconnect();
      return;
    }
    mqtt.publish(TOPIC_STATUS, "online", true); // only after subscriptions verified
    Serial.println("[MQTT] Connected + subscribed (terverifikasi)");
  } else {
    Serial.printf("[MQTT] Failed rc=%d\n", mqtt.state());
  }
}

static void TaskSensor(void*) {
  esp_task_wdt_add(NULL);
  TickType_t lastWake = xTaskGetTickCount();
  for (;;) {
    xSemaphoreTake(g_dataMutex, portMAX_DELAY);
    char current_mode[8];
    strncpy(current_mode, g_mode, sizeof(current_mode));
    float b_nh3    = g_batas_nh3;
    int   b_kotor  = g_batas_kotor;
    int   b_bersih = g_batas_bersih;
    float last_ph  = g_last_ph_value;
    // F-08: snapshot these two under the same mutex block instead of reading
    // the globals after xSemaphoreGive — avoids mixing old/new thresholds.
    float b_atas   = g_batas_atas;
    float b_bawah  = g_batas_bawah;
    // Drain sequence snapshot (Phase 8) — g_drain_seq/timeouts/phase-start are
    // shared with on_mqtt_message, so read them under the same lock as
    // everything else here (same discipline as F-08).
    DrainSeq      drain_seq_snapshot  = g_drain_seq;
    unsigned long timeout_kuras_ms    = g_timeout_kuras_ms;
    unsigned long timeout_isi_ms      = g_timeout_isi_ms;
    unsigned long phase_start_ms      = g_drain_phase_start_ms;
#ifdef MODE_UJI
    uint32_t      drain_uji_id        = g_drain_uji_id;
    uint32_t      drain_t_rx          = g_drain_t_rx;
#endif
    xSemaphoreGive(g_dataMutex);

#ifdef MODE_UJI
    uint32_t t_read0 = millis();
#endif
    SensorData fresh = sensors_read(current_mode, b_nh3, b_kotor, b_bersih, last_ph);
#ifdef MODE_UJI
    uint32_t t_sense = millis();  // UJI: titik awal T_cutoff (level baru diketahui)

    // UJI: jejak level hanya selama ada valve terbuka / sequence aktif (hindari banjir log)
    if (valve_isi_get() || valve_kuras_get() ||
        drain_seq_snapshot == SEQ_DRAINING || drain_seq_snapshot == SEQ_FILLING) {
      Serial.printf("[UJI] LEVEL %.1f cm valid=%d seq=%s baca_sensor=%lu ms\n",
                    fresh.water_level, fresh.water_level_valid ? 1 : 0,
                    drain_seq_name(drain_seq_snapshot), (unsigned long)(t_sense - t_read0));
    }
#endif

    // Interlock keselamatan: menutup valve di batas — jalan di KEDUA mode
    // (D2: MANUAL juga dapat interlock, bukan hanya AUTO). Membuka valve tetap
    // selalu inisiatif user/sequence, tidak pernah interlock ini.
    // Level tidak valid TIDAK PERNAH memenuhi kondisi batas manapun — root
    // cause fix AUDIT Firmware (sensor mati dulu terbaca "kolam kosong").
    if (fresh.water_level_valid) {
      if (fresh.water_level >= b_atas && valve_isi_get()) {
#ifndef MODE_UJI
        ValveCmd stop = { false, false };
#else
        ValveCmd stop = { false, false, 'I', 0, t_sense, fresh.water_level, b_atas };
#endif
        xQueueSend(g_actuatorQueue, &stop, 0);
      } else if (fresh.water_level <= b_bawah && valve_kuras_get()) {
#ifndef MODE_UJI
        ValveCmd stop = { false, false };
#else
        ValveCmd stop = { false, false, 'I', 0, t_sense, fresh.water_level, b_bawah };
#endif
        xQueueSend(g_actuatorQueue, &stop, 0);
      }
    }

    // ── Sequence kuras→isi otomatis (Phase 8, auto_drain) ────────────────────
    // Fungsi murni drain_seq_step() memutuskan next_state + valve yang harus
    // terbuka; penerapan ke hardware di sini idempotent (hanya enqueue bila
    // beda dari pembacaan relay aktual) — sama pola dengan interlock di atas,
    // supaya tidak membanjiri TaskActuator dengan perintah identik tiap tick.
    //
    // Guard di SEQ_DRAINING/SEQ_FILLING SAJA: sequence hanya boleh mendorong
    // valve selagi ia aktif berjalan. Tanpa guard ini, saat IDLE/ABORTED
    // drain_seq_step() selalu mengembalikan "kedua valve tertutup", dan blok
    // ini akan MENUTUP PAKSA valve yang baru saja dibuka manual oleh
    // user — sequence yang sudah berhenti tidak boleh terus mengklaim valve.
    if (drain_seq_snapshot == SEQ_DRAINING || drain_seq_snapshot == SEQ_FILLING) {
      unsigned long elapsed = millis() - phase_start_ms;
      DrainSeqInputs in = {
        fresh.water_level_valid, fresh.water_level, b_atas, b_bawah,
        elapsed, timeout_kuras_ms, timeout_isi_ms
      };
      DrainSeqOutputs out = drain_seq_step(drain_seq_snapshot, in);

      if (out.next_state != drain_seq_snapshot) {
        Serial.printf("[DRAIN] %s -> %s\n", drain_seq_name(drain_seq_snapshot), drain_seq_name(out.next_state));
        xSemaphoreTake(g_dataMutex, portMAX_DELAY);
        g_drain_seq            = out.next_state;
        g_drain_phase_start_ms = millis();
        xSemaphoreGive(g_dataMutex);
      }

      if (out.valve_isi_open != valve_isi_get() || out.valve_kuras_open != valve_kuras_get()) {
#ifndef MODE_UJI
        ValveCmd cmd = { out.valve_isi_open, out.valve_kuras_open };
#else
        // UJI: buka kuras pertama = jawaban atas auto_drain -> diukur dari pesan tiba;
        // selain itu (tutup di batas / buka isi pasca-interlock) diukur dari bacaan sensor.
        bool open_kuras_from_cmd = out.valve_kuras_open && drain_seq_snapshot == SEQ_DRAINING;
        ValveCmd cmd = { out.valve_isi_open, out.valve_kuras_open, 'S',
                         open_kuras_from_cmd ? drain_uji_id : 0u,
                         open_kuras_from_cmd ? drain_t_rx : t_sense,
                         fresh.water_level,
                         drain_seq_snapshot == SEQ_DRAINING ? b_bawah : b_atas };
#endif
        xQueueSend(g_actuatorQueue, &cmd, 0);
      }
    }

    // ── Pengaman 1: deteksi MACET (berbasis kemajuan, bukan waktu) ───────────
    // Laju air bervariasi antar instalasi, jadi "sudah berapa lama" bukan
    // ukuran yang sahih — mengisi pelan tapi jalan itu normal. Yang tidak
    // normal: valve terbuka dan tinggi air TIDAK bergerak sama sekali. Itu
    // berarti sensor mati, valve macet, suplai mati, atau pipa tersumbat.
    // Selama level masih maju (sekecil apa pun), timer terus di-reset.
    //
    // SIFON (kedua katup terbuka) dikecualikan: di sana level memang dirancang
    // tetap, sehingga deteksi macet akan salah tuduh. Sifon dijaga plafon
    // absolut VALVE_MAX_OPEN_MS di bawah.
    {
      static bool          s_tracking     = false;
      static bool          s_tracking_isi = false;
      static float         s_ref_cm       = 0.0f;
      static unsigned long s_ref_ms       = 0;

      bool isi_open   = valve_isi_get();
      bool kuras_open = valve_kuras_get();
      bool single     = (isi_open != kuras_open);   // tepat satu katup terbuka

      if (!single) {
        s_tracking = false;                          // tertutup, atau sifon
      } else if (!s_tracking || s_tracking_isi != isi_open) {
        s_tracking     = true;                       // baru buka / ganti katup
        s_tracking_isi = isi_open;
        s_ref_cm       = fresh.water_level;
        s_ref_ms       = millis();
      } else {
        // Isi harus NAIK, kuras harus TURUN — arah kemajuan berbeda.
        bool maju = isi_open
                    ? (fresh.water_level > s_ref_cm + VALVE_PROGRESS_EPS_CM)
                    : (fresh.water_level < s_ref_cm - VALVE_PROGRESS_EPS_CM);
        if (maju) {
          s_ref_cm = fresh.water_level;
          s_ref_ms = millis();
        } else if (millis() - s_ref_ms >= VALVE_STALL_TIMEOUT_MS) {
          Serial.printf("[SAFETY] %s macet — level diam di %.1f cm selama %lu ms, force close\n",
                        isi_open ? "ISI" : "KURAS", s_ref_cm, (unsigned long)VALVE_STALL_TIMEOUT_MS);
          ValveCmd stop = { false, false };
          xQueueSend(g_actuatorQueue, &stop, 0);
          abort_drain_seq_if_active(); // rule 6: jangan biarkan sequence "mengira" valve masih terbuka
          s_tracking = false;
        }
      }
    }

    // ── Pengaman 2: plafon absolut ───────────────────────────────────────────
    // Jaring terakhir, berlaku di KEDUA mode dan untuk sifon: valve terbuka
    // melebihi VALVE_MAX_OPEN_MS ditutup apa pun bacaan sensornya. Menangkap
    // kasus yang lolos deteksi macet, mis. sensor drift perlahan yang terus
    // terlihat "maju" padahal air tidak benar-benar mengalir.
    if (valve_open_too_long()) {
      Serial.println("[SAFETY] Valve terbuka melebihi VALVE_MAX_OPEN_MS — force close");
      ValveCmd stop = { false, false };
      xQueueSend(g_actuatorQueue, &stop, 0);
      // Sama alasan seperti stall detector di atas: backstop ini juga bisa
      // menutup valve yang sedang dipakai sequence auto_drain (mis. isi macet
      // pelan tanpa terdeteksi stall tapi kena plafon 2 jam) — sequence harus
      // tahu, bukan mencoba membuka lagi tick berikutnya.
      abort_drain_seq_if_active();
    }

    // Merge TaskSampling-owned pH and pump state into fresh before storing
    xSemaphoreTake(g_dataMutex, portMAX_DELAY);
    fresh.ph_value       = g_last_ph_value;
    fresh.ph_voltage     = g_last_ph_voltage;
    fresh.ph_settled     = g_last_ph_settled;
    fresh.ph_age_sec     = (g_last_ph_sample_ms > 0)
                             ? (float)(millis() - g_last_ph_sample_ms) / 1000.0f
                             : 0.0f;
    strncpy(fresh.sampling_state, g_sampling_state, sizeof(fresh.sampling_state) - 1);
    fresh.sampling_state[sizeof(fresh.sampling_state) - 1] = '\0';
    strncpy(fresh.sampling_mode, g_sampling_manual ? "MANUAL" : "AUTO", sizeof(fresh.sampling_mode) - 1);
    fresh.pump_fill_status  = pump_fill_get();
    fresh.pump_drain_status = pump_drain_get();
    fresh.valve_isi_status  = valve_isi_get();
    fresh.valve_kuras_status = valve_kuras_get();
    g_data = fresh;
    xSemaphoreGive(g_dataMutex);

    esp_task_wdt_reset();
    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(SENSOR_INTERVAL));
  }
}

static void TaskMQTT(void*) {
  esp_task_wdt_add(NULL);
  TickType_t lastTelemetry     = xTaskGetTickCount();
  TickType_t lastWifiReconnect = xTaskGetTickCount();
  TickType_t lastMqttReconnect = xTaskGetTickCount();
  // F-04: liveness watchdog. esp_task_wdt_reset() below only proves this task
  // is still scheduling, not that MQTT is actually useful (see F-01). Track
  // the last SUCCESSFUL telemetry publish instead; restart if it goes stale.
  // Init to millis() at task start, NOT 0, or this fires immediately on boot.
  unsigned long lastPublishOkMs = millis();
  for (;;) {
    if (WiFi.status() != WL_CONNECTED &&
        (xTaskGetTickCount() - lastWifiReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL))) {
      wifi_connect(); lastWifiReconnect = xTaskGetTickCount();
    }
    if (!mqtt.connected() && WiFi.status() == WL_CONNECTED &&
        (xTaskGetTickCount() - lastMqttReconnect > pdMS_TO_TICKS(RECONNECT_INTERVAL))) {
      mqtt_connect(); lastMqttReconnect = xTaskGetTickCount();
    }
    mqtt.loop();
    esp_task_wdt_reset();

#ifdef MODE_UJI
    // UJI: kirim event relay. t_pub dicatat supaya skrip bisa memotong waktu
    // antre di node dari round-trip: satu_arah ~= (RTT - (t_pub - t_src)) / 2.
    UjiEvent ev;
    while (mqtt.connected() && xQueueReceive(g_ujiQueue, &ev, 0) == pdTRUE) {
      StaticJsonDocument<320> j;
      j["node_id"] = NODE_ID;  j["aksi"]  = ev.aksi;
      char src[2] = { ev.src, 0 };
      j["src"]     = src;      j["uji_id"] = ev.uji_id;
      j["t_src"]   = ev.t_src; j["t_act"]  = ev.t_act;  j["t_pub"] = (uint32_t)millis();
      j["level"]   = ev.level; j["target"] = ev.target;
      char ub[320];
      serializeJson(j, ub, sizeof(ub));
      mqtt.publish(TOPIC_UJI, ub);
    }

    // Salinan Serial, sesudah event uji supaya pewaktuan tidak tertunda. Maks 20 baris/putaran.
    char lb[256];
    for (int i = 0; i < 20 && mqtt.connected() && Serial.popLine(lb, sizeof(lb)); i++)
      mqtt.publish(TOPIC_LOG, lb);

#endif
    if (millis() - lastPublishOkMs > MQTT_DEAD_TIMEOUT_MS) {
      Serial.println("[MQTT] Tidak ada publish sukses dalam batas waktu — restart");
      Serial.flush();
      ESP.restart();
    }

    if (xTaskGetTickCount() - lastTelemetry >= pdMS_TO_TICKS(TELEMETRY_INTERVAL)) {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      SensorData snap = g_data;
      unsigned long age_ms = (g_last_ph_sample_ms > 0) ? (millis() - g_last_ph_sample_ms) : 0;
      bool is_manual_snap = g_sampling_manual;
      DrainSeq drain_seq_snap = g_drain_seq;
      xSemaphoreGive(g_dataMutex);

      StaticJsonDocument<1536> doc;
      doc["node_id"]            = NODE_ID;
      doc["mq135_adc"]          = snap.mq135_adc;
      doc["mq135_voltage"]      = snap.mq135_voltage;
      doc["mq135_rs"]           = snap.mq135_rs;
      doc["mq135_ratio"]        = snap.mq135_ratio;
      doc["ammonia_ppm"]        = snap.ammonia_ppm;
      doc["ammonia_status"]     = snap.ammonia_status;
      doc["mq135_status"]       = snap.mq135_status;
      doc["ph_voltage"]         = snap.ph_voltage;
      doc["ph_value"]           = snap.ph_value;
      doc["temperature_value"]  = snap.temperature_value;
      doc["box_temperature"]    = snap.box_temperature;
      doc["turbidity_adc"]      = snap.turbidity_adc;
      doc["turbidity_voltage"]  = snap.turbidity_voltage;
      doc["turbidity_status"]   = snap.turbidity_status;
      doc["water_level"]        = snap.water_level;
      doc["water_level_valid"]  = snap.water_level_valid;
      doc["drain_seq"]          = drain_seq_name(drain_seq_snap);
      doc["valve_isi_status"]   = snap.valve_isi_status;
      doc["valve_kuras_status"] = snap.valve_kuras_status;
      doc["water_mode"]         = snap.water_mode;
      doc["status_kolam"]       = snap.status_kolam;
      // Phase 1 sampling fields
      doc["ph_age_sec"]         = age_ms / 1000.0f;
      doc["ph_settled"]         = snap.ph_settled;
      doc["sampling_state"]     = snap.sampling_state;
      doc["sampling_mode"]      = is_manual_snap ? "MANUAL" : "AUTO";
      doc["pump_fill_status"]   = pump_fill_get();
      doc["pump_drain_status"]  = pump_drain_get();

      char buf[1536];
      size_t json_len = serializeJson(doc, buf, sizeof(buf));
      if (json_len >= sizeof(buf) - 1)
        Serial.println("[MQTT] JSON truncated — naikkan buf size");
      if (mqtt.connected()) {
        if (mqtt.publish(TOPIC_TELEMETRY, buf)) lastPublishOkMs = millis();
        else Serial.println("[MQTT] Publish failed");
      }
      lastTelemetry = xTaskGetTickCount();
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

static void TaskActuator(void*) {
  ValveCmd cmd;
  for (;;) {
    if (xQueueReceive(g_actuatorQueue, &cmd, portMAX_DELAY)) {
#ifdef MODE_UJI
      bool isi0 = valve_isi_get(), kuras0 = valve_kuras_get();
#endif
      if (cmd.open_isi && cmd.open_kuras) valve_sifon_set(true);
      else if (cmd.open_isi)             valve_isi_set(true);
      else if (cmd.open_kuras)           valve_kuras_set(true);
      else                               valve_sifon_set(false);
#ifdef MODE_UJI
      uint32_t t_act = millis();  // UJI: relay sudah ditulis
      bool isi1 = valve_isi_get(), kuras1 = valve_kuras_get();

      // UJI: hanya perubahan relay nyata yang dicatat. Interlock + sequence bisa
      // mengantre dua "tutup" di tick yang sama; yang kedua bukan event.
      if (isi0 != isi1 || kuras0 != kuras1) {
        UjiEvent ev = {};
        const char* aksi = (isi1 && kuras1)  ? "SIFON_BUKA"
                         : (isi1 && !isi0)   ? "ISI_BUKA"
                         : (kuras1 && !kuras0) ? "KURAS_BUKA"
                         : (kuras0 && !kuras1) ? "KURAS_TUTUP" : "ISI_TUTUP";
        strncpy(ev.aksi, aksi, sizeof(ev.aksi) - 1);
        ev.src = cmd.src ? cmd.src : '-';
        ev.uji_id = cmd.uji_id; ev.t_src = cmd.t_src; ev.t_act = t_act;
        ev.level = cmd.level;   ev.target = cmd.target;
        bool cutoff = (cmd.src == 'S' || cmd.src == 'I') && strstr(aksi, "TUTUP");
        if (cutoff) {
          Serial.printf("[UJI] CUTOFF %s level=%.1f cm target=%.1f cm galat=%.1f cm T_cutoff=%lu ms\n",
                        aksi, ev.level, ev.target, fabsf(ev.level - ev.target),
                        (unsigned long)(t_act - ev.t_src));
        } else {
          Serial.printf("[UJI] RELAY %s src=%c id=%lu T_proses=%lu ms level=%.1f cm\n",
                        aksi, ev.src, (unsigned long)ev.uji_id,
                        (unsigned long)(t_act - ev.t_src), ev.level);
        }
        xQueueSend(g_ujiQueue, &ev, 0);
      }
#endif
    }
  }
}

// ── TaskSampling: sidestream pH sampling state machine ───────────────────────
// Owns FILL and DRAIN pumps and the pH electrode exclusively.
// AUTO mode: IDLE → RINSE → FILL → SETTLE → READ → DRAIN → repeat.
// MANUAL mode: applies requested pump state; safety auto-off at PUMP_MANUAL_TIMEOUT_MS.
static void TaskSampling(void*) {
  esp_task_wdt_add(NULL);
  unsigned long cycle_start = millis();

  for (;;) {
    // ── Snapshot mode ────────────────────────────────────────────────────────
    xSemaphoreTake(g_dataMutex, portMAX_DELAY);
    bool         is_manual  = g_sampling_manual;
    bool         want_fill  = g_manual_pump_fill;
    bool         want_drain = g_manual_pump_drain;
    unsigned long manual_on = g_manual_pump_on_ms;
    unsigned long interval  = g_sampling_cfg.interval_ms;
    xSemaphoreGive(g_dataMutex);

    // ── MANUAL MODE ──────────────────────────────────────────────────────────
    if (is_manual) {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "MANUAL", sizeof(g_sampling_state) - 1);
      xSemaphoreGive(g_dataMutex);

      if ((millis() - manual_on) >= PUMP_MANUAL_TIMEOUT_MS) {
        // Safety auto-off
        xSemaphoreTake(g_dataMutex, portMAX_DELAY);
        g_manual_pump_fill  = false;
        g_manual_pump_drain = false;
        g_sampling_manual   = false;
        xSemaphoreGive(g_dataMutex);
        pumps_all_off();
        cycle_start = millis(); // reset idle timer so we don't immediately start a new cycle
      } else {
        if (want_fill)       pump_fill_set(true);
        else if (want_drain) pump_drain_set(true);
        else                 pumps_all_off();
      }
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }

    // ── AUTO MODE: IDLE — wait for interval ──────────────────────────────────
    pumps_all_off();
    xSemaphoreTake(g_dataMutex, portMAX_DELAY);
    strncpy(g_sampling_state, "IDLE", sizeof(g_sampling_state) - 1);
    xSemaphoreGive(g_dataMutex);

#if !SAMPLING_AUTO_ENABLED
    // Siklus otomatis mati: tetap IDLE, hanya bereaksi ke perintah pompa manual.
    esp_task_wdt_reset();
    vTaskDelay(pdMS_TO_TICKS(500));
    continue;
#endif

    while (millis() - cycle_start < interval) {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      bool m = g_sampling_manual;
      xSemaphoreGive(g_dataMutex);
      if (m) break;
      esp_task_wdt_reset();
      vTaskDelay(pdMS_TO_TICKS(500));
    }
    xSemaphoreTake(g_dataMutex, portMAX_DELAY);
    bool preempted = g_sampling_manual;
    xSemaphoreGive(g_dataMutex);
    if (preempted) continue;

    // ── RINSE ────────────────────────────────────────────────────────────────
    bool abort_cycle = false;
    {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "RINSE", sizeof(g_sampling_state) - 1);
      unsigned long phase_ms = g_sampling_cfg.rinse_ms;
      xSemaphoreGive(g_dataMutex);
      pump_fill_set(true);
      for (unsigned long t = 0; t < phase_ms && !abort_cycle; t += 500) {
        esp_task_wdt_reset();
        vTaskDelay(pdMS_TO_TICKS(500));
        xSemaphoreTake(g_dataMutex, portMAX_DELAY);
        abort_cycle = g_sampling_manual;
        xSemaphoreGive(g_dataMutex);
      }
      if (abort_cycle) { pumps_all_off(); cycle_start = millis(); continue; }
    }

    // ── FILL ─────────────────────────────────────────────────────────────────
    {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "FILL", sizeof(g_sampling_state) - 1);
      unsigned long phase_ms = g_sampling_cfg.fill_ms;
      xSemaphoreGive(g_dataMutex);
      pump_fill_set(true);
      for (unsigned long t = 0; t < phase_ms && !abort_cycle; t += 500) {
        esp_task_wdt_reset();
        vTaskDelay(pdMS_TO_TICKS(500));
        xSemaphoreTake(g_dataMutex, portMAX_DELAY);
        abort_cycle = g_sampling_manual;
        xSemaphoreGive(g_dataMutex);
      }
      if (abort_cycle) { pumps_all_off(); cycle_start = millis(); continue; }
    }

    // ── SETTLE (pumps OFF — breaks conductive bridge) ─────────────────────────
    {
      pumps_all_off();
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "SETTLE", sizeof(g_sampling_state) - 1);
      unsigned long phase_ms = g_sampling_cfg.settle_ms;
      xSemaphoreGive(g_dataMutex);
      for (unsigned long t = 0; t < phase_ms && !abort_cycle; t += 500) {
        esp_task_wdt_reset();
        vTaskDelay(pdMS_TO_TICKS(500));
        xSemaphoreTake(g_dataMutex, portMAX_DELAY);
        abort_cycle = g_sampling_manual;
        xSemaphoreGive(g_dataMutex);
      }
      if (abort_cycle) { pumps_all_off(); cycle_start = millis(); continue; }
    }

    // ── READ (settle-detect: Δ < SAMPLE_SETTLE_EPS over SAMPLE_SETTLE_WIN reads) ──
    {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "READ", sizeof(g_sampling_state) - 1);
      unsigned long read_max = g_sampling_cfg.read_max_ms;
      xSemaphoreGive(g_dataMutex);

      float        ph_buf[SAMPLE_SETTLE_WIN] = {};
      int          ph_idx   = 0;
      bool         buf_full = false;
      bool         settled  = false;
      float        ph_sum   = 0.0f;
      int          ph_count = 0;
      float        final_ph   = 7.0f;
      float        final_volt = 0.0f;
      unsigned long t_start = millis();

      while ((millis() - t_start) < read_max) {
        float v = 0.0f;
        float ph = sensors_read_ph(v);
        ph_buf[ph_idx] = ph;
        ph_idx = (ph_idx + 1) % SAMPLE_SETTLE_WIN;
        if (ph_idx == 0) buf_full = true;
        int count = buf_full ? SAMPLE_SETTLE_WIN : ph_idx;

        if (count >= SAMPLE_SETTLE_WIN) {
          float mn = ph_buf[0], mx = ph_buf[0], s = 0.0f;
          for (int i = 0; i < SAMPLE_SETTLE_WIN; i++) {
            if (ph_buf[i] < mn) mn = ph_buf[i];
            if (ph_buf[i] > mx) mx = ph_buf[i];
            s += ph_buf[i];
          }
          if ((mx - mn) < SAMPLE_SETTLE_EPS) {
            settled    = true;
            final_ph   = s / SAMPLE_SETTLE_WIN;
            final_volt = v;
            break;
          }
        }
        ph_sum += ph; ph_count++;
        final_ph   = (ph_count > 0) ? ph_sum / ph_count : ph;
        final_volt = v;
        esp_task_wdt_reset();
        vTaskDelay(pdMS_TO_TICKS(200));
      }

      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      g_last_ph_value     = final_ph;
      g_last_ph_voltage   = final_volt;
      g_last_ph_settled   = settled;
      g_last_ph_sample_ms = millis();
      g_data.ph_value     = final_ph;
      g_data.ph_voltage   = final_volt;
      g_data.ph_settled   = settled;
      xSemaphoreGive(g_dataMutex);
      Serial.printf("[SAMPLING] pH=%.3f settled=%d\n", final_ph, (int)settled);
    }

    // ── DRAIN ────────────────────────────────────────────────────────────────
    {
      xSemaphoreTake(g_dataMutex, portMAX_DELAY);
      strncpy(g_sampling_state, "DRAIN", sizeof(g_sampling_state) - 1);
      unsigned long phase_ms = g_sampling_cfg.drain_ms;
      xSemaphoreGive(g_dataMutex);
      pump_drain_set(true);
      for (unsigned long t = 0; t < phase_ms; t += 500) {
        esp_task_wdt_reset();
        vTaskDelay(pdMS_TO_TICKS(500));
      }
      pumps_all_off();
    }

    cycle_start = millis();
    esp_task_wdt_reset();
  }
}

void setup() {
  // F-06: GPIO27/33/32 float undefined between reset and pinMode(), and an
  // active-low relay board can read that float as "energise" — a brief
  // unintended valve/pump pulse every boot. Calling these first narrows (does
  // NOT eliminate) that window; a hardware pull-up on each relay signal line
  // is the real fix and is out of scope here.
  actuators_init();
  pumps_init();

  Serial.begin(115200);
  Serial.println("\n[Node1] SiNila Water Quality Node booting...");
#ifdef MODE_UJI
  // Uji meja: esp_reset_reason_t (1=POWERON 3=SW 4=PANIC 5=INT_WDT 6=TASK_WDT 9=BROWNOUT).
  Serial.printf("[UJI] reset reason: %d\n", (int)esp_reset_reason());
#endif

  // Cek runnable Phase 8 — fungsi murni, tidak butuh hardware/mutex/WiFi.
  drain_seq_selfcheck();
  sensors_ultrasonic_selfcheck();

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  ads_manager_init();
  sensors_init();

  g_dataMutex     = xSemaphoreCreateMutex();
  g_actuatorQueue = xQueueCreate(5, sizeof(ValveCmd));
#ifdef MODE_UJI
  g_ujiQueue      = xQueueCreate(10, sizeof(UjiEvent));
  Serial.printf("[UJI] Firmware PENGUJIAN node1 -- SENSOR_INTERVAL=%d ms, telemetri=%d ms\n",
                SENSOR_INTERVAL, TELEMETRY_INTERVAL);
#endif

  strcpy(g_data.mq135_status,     "WARMUP");
  strcpy(g_data.water_mode,       "MANUAL");
  strcpy(g_data.ammonia_status,   "BERSIH");
  strcpy(g_data.turbidity_status, "OFFLINE");
  strcpy(g_data.status_kolam,     "NORMAL");
  strcpy(g_sampling_state,        "IDLE");

  esp_task_wdt_config_t wdt_config = {
    .timeout_ms     = 15000,
    .idle_core_mask = 0,
    .trigger_panic  = true,
  };
  esp_err_t err = esp_task_wdt_init(&wdt_config);
  if (err != ESP_OK) esp_task_wdt_reconfigure(&wdt_config);
  esp_task_wdt_add(NULL);

  wifi_connect();
  mqtt_connect();

  xTaskCreatePinnedToCore(TaskSensor,   "Sensor",   8192, NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(TaskMQTT,     "MQTT",     8192, NULL, 3, NULL, 1);
  xTaskCreatePinnedToCore(TaskActuator, "Actuator", 4096, NULL, 2, NULL, 1);
  xTaskCreatePinnedToCore(TaskSampling, "Sampling", 8192, NULL, 2, NULL, 0);

  esp_task_wdt_delete(NULL);
  Serial.println("[Node1] FreeRTOS tasks started");
}

void loop() { vTaskDelete(NULL); }
