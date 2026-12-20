#pragma once

// Mode uji meja (Bab 6 laporan, docs/uji-meja-alat.md). Untuk firmware lapangan biarkan
// baris di bawah dikomentari. Hapus "//" untuk menyalakan pewaktu "[UJI] ..." dan
// publish ke sinila/test/node1/uji.
// Pada MODE_UJI, ADS1115 tidak dibaca (uji meja hanya ultrasonik + relay valve).
#define MODE_UJI

// WiFi credentials
#define WIFI_SSID       "Sinila-Demo"
#define WIFI_PASSWORD   "Sinila-1234"

// MQTT broker
#define MQTT_BROKER     "192.168.8.100"
#define MQTT_PORT       1883
#define NODE_ID         "node1"

// MQTT topics
#define TOPIC_TELEMETRY       "sinila/node1/telemetry"
#define TOPIC_STATUS          "sinila/node1/status"
#define TOPIC_VALVE_CMD       "sinila/node1/valve/command"
#define TOPIC_MODE_CMD        "sinila/node1/mode/command"
#define TOPIC_THRESHOLD_CMD   "sinila/node1/threshold/command"
#define TOPIC_CALIBRATION_CMD "sinila/node1/calibration/command"
#define TOPIC_SAMPLING_CMD    "sinila/node1/sampling/command"
#define TOPIC_PUMP_CMD        "sinila/node1/pump/command"

// ADS1115 — menggantikan internal ADC untuk semua sensor analog
// Channel: A0=pH, A1=Turbidity, A2=MQ135
#define ADS_I2C_ADDR    0x48

// I2C pins (untuk ADS1115, pin 21/22 sama dengan bekas OLED)
#define I2C_SDA_PIN  21
#define I2C_SCL_PIN  22

// Sensor pins (digital only — analog via ADS1115)
#define TEMP_PIN         4   // OneWire DS18B20 (suhu air)
#define BOX_TEMP_PIN     5   // OneWire DS18B20 (suhu box)
#define TRIG_PIN        18   // HC-SR04 trigger
#define ECHO_PIN        19   // HC-SR04 echo

// Actuator pins
#define VALVE_ISI_PIN    27
#define VALVE_KURAS_PIN  14

// Sampling pump pins (dual-channel relay, failsafe OFF) — ex-pH/turbidity GPIO, now outputs
#define PUMP_FILL_PIN    33   // ex-pH  GPIO — pond → container
#define PUMP_DRAIN_PIN   32   // ex-turbidity GPIO — container → waste
#define PUMP_OFF         HIGH // active-low relay; de-energized = OFF (failsafe)
#define PUMP_ON          LOW

// NC valve logic (SRS 6.1 — failsafe jika daya mati)
#define VALVE_CLOSED    HIGH
#define VALVE_OPEN      LOW

// Timing (ms)
#define SENSOR_INTERVAL     5000
#define TELEMETRY_INTERVAL  28800   // 86400000/3000 ≈ 3000 telemetry rows/day (was 30000)
#define RECONNECT_INTERVAL  5000
#define MQTT_DEAD_TIMEOUT_MS 300000 // liveness watchdog: restart bila tak ada publish telemetry sukses selama ini (F-04)

// Sensor-independent backstop: force-close a valve if it's been open longer than
// this, regardless of ultrasonic reading (AUTO interlock relies on water_level,
// which fails toward 0 if the HC-SR04 loses echo — see AUDIT Firmware doc).
// Applies in BOTH modes; MANUAL has no interlock at all.
// Field-tuning knob: a real pond fill/drain may legitimately take a while —
// raise this after bench testing if it trips during normal operation.
// ── Pengaman valve terbuka ──────────────────────────────────────────────────
// Batas WAKTU tidak bisa membedakan "mengisi pelan tapi jalan" dari "rusak dan
// tak akan pernah selesai" — laju air bervariasi antar instalasi. Yang tidak
// bervariasi: kalau air benar-benar mengalir, tinggi air PASTI bergerak.
// Karena itu pengaman utamanya deteksi macet (berbasis kemajuan), bukan waktu.
//
// Kalibrasi VALVE_STALL_TIMEOUT_MS dari laju TERLAMBAT yang mungkin terjadi:
//   laju minimum (cm/menit) = VALVE_PROGRESS_EPS_CM / (VALVE_STALL_TIMEOUT_MS / 60000)
//   nilai di bawah = 1.0 cm / 10 menit = 0.1 cm/menit (≈ 6 cm/jam).
// Kalau instalasimu bisa lebih lambat dari itu, NAIKKAN timeout — kalau tidak,
// pengisian yang sah akan terputus di tengah. Ukur laju sungguhan dulu.
#define VALVE_STALL_TIMEOUT_MS  600000   // 10 menit TANPA kemajuan → tutup paksa
#define VALVE_PROGRESS_EPS_CM      1.0f  // kemajuan minimum; HARUS di atas noise
                                         // ultrasonik setelah median-5 + EMA 0.25
// Plafon absolut. Dipakai untuk mode SIFON — kedua katup terbuka dan tinggi air
// memang dirancang tetap, sehingga deteksi macet akan salah tuduh di sana.
// Juga jaring terakhir bila sensor memberi "kemajuan palsu" (drift perlahan).
#define VALVE_MAX_OPEN_MS      7200000   // 2 jam

// 1 = siklus sampling pH otomatis berjalan. 0 = pompa FILL/DRAIN tidak pernah menyala
// sendiri (uji pompa manual dari dashboard tetap bisa). Dimatikan untuk presentasi.
#define SAMPLING_AUTO_ENABLED  0

// ── pH sidestream sampling cycle (ms) — tunable via dashboard ───────────────
#define SAMPLE_RINSE_MS        20000  // FILL pump: flush hose+container volumes (overflow out)
#define SAMPLE_FILL_MS         30000  // FILL pump: reach working level (overflow-protected)
#define SAMPLE_SETTLE_MS       20000  // pumps OFF: break conductive bridge + stabilize
#define SAMPLE_READ_MAX_MS     10000  // max pH read window (settle-detect may finish earlier)
#define SAMPLE_DRAIN_MS        30000  // DRAIN pump: down to residual wet well
#define SAMPLE_INTERVAL_MS    300000  // full cycle period (default 5 min → 288/day)
#define SAMPLE_INTERVAL_MIN_MS 120000 // floor (active ≈108s + margin) → caps target ~720/day

// Settle detection
#define SAMPLE_SETTLE_EPS    0.05f    // pH (max-min) over window considered "settled"
#define SAMPLE_SETTLE_WIN    6        // consecutive pH reads inside EPS to declare settled

// Manual pump test (dashboard) — safety auto-off against dry-run / dead-head
#define PUMP_MANUAL_TIMEOUT_MS 60000

// Threshold operasional defaults (ADS1115 16-bit scale untuk turbidity)
#define DEFAULT_BATAS_ATAS    59.0f
#define DEFAULT_BATAS_BAWAH   50.0f
#define DEFAULT_BATAS_NH3     1.50f    // ppm (dengan R0=85)
#define DEFAULT_BATAS_KOTOR   18500    // 16-bit ADS count
#define DEFAULT_BATAS_BERSIH  20000    // 16-bit ADS count

// Pengurasan otomatis kuras→isi (Phase 8) — plafon waktu per fase sequence.
// Configurable runtime via TOPIC_THRESHOLD_CMD (timeout_isi_ms/timeout_kuras_ms).
// D6: kuras yang timeout HARUS abort (tidak lanjut isi) — kolam tak punya
// overflow, mengisi buta = risiko banjir. Field-tuning knob: sesuaikan dengan
// laju kuras/isi sungguhan hasil pengukuran di lapangan.
#define DEFAULT_TIMEOUT_ISI_MS    3600000UL  // 1 jam
#define DEFAULT_TIMEOUT_KURAS_MS  1800000UL  // 30 menit

// Parameter kalibrasi defaults
// !!! WAJIB KALIBRASI ULANG dengan alat ukur dan larutan buffer di hardware !!!
#define TINGGI_SENSOR     120.0f     // cm — tinggi sensor dari permukaan air maksimum
#define MQ135_R0          85.0f     // resistansi udara bersih (kOhm equiv)
#define MQ135_RL_KOHM     10.0f     // load resistor kOhm
#define MQ135_VCC         5.0f      // MQ135 supply voltage (bukan 3.3V — hati-hati!)
#define MQ135_REG_A       116.6020682f
#define MQ135_REG_B       -2.769034857f
#define MQ135_WARMUP_MS   (10UL * 60 * 1000)

// pH 3-point calibration — nilai tegangan ADS1115 (volt)
// !!! WAJIB KALIBRASI ULANG: celup elektroda ke buffer pH4/7/10, tunggu 3-5 menit stabil !!!
#define PH_V4   3.450f
#define PH_V7   3.110f
#define PH_V10  2.886f

// Filter params
#define TURBIDITY_ALPHA   0.45f

// ── Ultrasonik HC-SR04 ──────────────────────────────────────────────────────
// Spike naik/turun yang terlihat di dashboard hampir semuanya LOLOS GERBANG,
// bukan lolos filter: jendela lama 2..120 cm ~8x lebih lebar dari yang mungkin
// secara fisik, jadi dering probe (jarak sangat pendek) dan echo multipath
// dinding (jarak sangat panjang) masuk sebagai "data sah". Perketat gerbangnya
// dulu; filter apa pun tidak bisa memperbaiki sampel yang seharusnya dibuang.
//
// KNOB KALIBRASI LAPANGAN — ukur, jangan percaya angka di bawah:
#define ULTRASONIC_MIN_CM          25.0f  // jarak buta probe; di bawah ini transduser
                                          // masih berdering dari burst-nya sendiri.
                                          // 25 cm diwarisi dari rancangan awal probe tahan
                                          // air (zona buta 20-25 cm); HC-SR04 yang terpasang
                                          // terbaca mulai ±2 cm, jadi ini gerbang, bukan batas
                                          // sensor. Sesuaikan dengan geometri pemasanganmu.
#define ULTRASONIC_MAX_CM          90.0f  // batas jauh dari geometri tangki, BUKAN dari
                                          // tinggi sensor. Jarak kerja nyata =
                                          // tinggi_sensor - tinggi_air; di level 50-59 cm
                                          // dengan sensor 120 cm itu hanya 61-70 cm.
                                          // ATURAN SETEL: sedikit di atas jarak kerja
                                          // TERJAUH-mu = level TERENDAH yang masih ingin
                                          // kamu percaya. 90 cm -> level >= 30 cm, masih
                                          // 20 cm di bawah DEFAULT_BATAS_BAWAH (50).
                                          // Di bawah itu dilaporkan INVALID -> fallback
                                          // timer Phase 8 mengambil alih (arah aman).
                                          // Makin ketat, makin banyak multipath tertolak;
                                          // 115 masih meloloskan echo dinding 110 cm.
#define ULTRASONIC_PING_GAP_MS        60  // datasheet minta >=60 ms per siklus. Pada 20 ms
                                          // ekor gaung ping SEBELUMNYA masih hidup dan
                                          // terbaca sebagai echo ping berikutnya.
#define ULTRASONIC_ECHO_TIMEOUT_US 15000UL // ~2.5 m PP. Timeout lama 70 ms = 12 m: cuma
                                          // memperbesar peluang menangkap echo jauh.
#define ULTRASONIC_MIN_VALID           3  // butuh >=3 dari 5 ping sah. Saat permukaan
                                          // berbusa, sampel yatim yang lolos justru yang
                                          // paling mungkin multipath — jangan dipercaya.
#define ULTRASONIC_MAX_JUMP_CM      3.0f  // lompatan maks antar pembacaan (5 detik).
                                          // Fisika: kolam tak bisa berubah sejauh ini
                                          // dalam 5 detik. Naikkan bila laju valve-mu
                                          // sungguhan lebih deras dari itu.
#define ULTRASONIC_JUMP_ACCEPT         5  // setelah N tolakan beruntun (~25 s), TERIMA —
                                          // supaya perubahan sah (ember, valve manual)
                                          // tidak terkunci selamanya.
#define ULTRASONIC_RESEED_INVALID      5  // setelah N pembacaan invalid beruntun, buang
                                          // nilai terfilter: saat sensor pulih jangan
                                          // diseret nilai basi dari berjam-jam lalu.
#define ULTRASONIC_SMOOTH           0.5f  // EMA penghalus SETELAH penolakan. Dulu 0.25 dan
                                          // dipakai sebagai satu-satunya pertahanan — EMA
                                          // tidak menolak outlier, ia menyebarkannya:
                                          // 1 ping buruk terlihat ~30 detik. Sekarang
                                          // outlier sudah ditolak, jadi lag tak perlu.
#define ULTRASONIC_DEBUG               0  // 1 = cetak kelima jarak mentah + alasan tolak
                                          // ke Serial. Nyalakan saat kalibrasi bangku
                                          // untuk melihat penyebab spike yang dominan.

// Kecepatan suara bergantung suhu: c = 331.3 + 0.606*T m/s. Patokan lama 343 m/s
// (20 C) meleset ~3% di box outdoor 40 C = ~2-3 cm pada jarak kerja, dan melayang
// mengikuti jam — persis pola "beda dengan ukuran manual" yang tidak pernah hilang
// dengan filter apa pun. Dikompensasi pakai DS18B20 suhu box yang SUDAH terpasang
// (BOX_TEMP_PIN); nilai di bawah hanya dipakai bila sensor itu tidak terbaca.
// ponytail: suhu box != suhu kolom udara di atas kolam. Selisih tetap terserap
// kalibrasi tinggi_sensor; tambah offset sendiri hanya kalau pengukuran menuntut.
#define ULTRASONIC_FALLBACK_TEMP_C  20.0f

#ifdef MODE_UJI
#include "serial_mqtt.h"   // Serial juga dikirim ke MQTT (sinila/test/node1/log)
#endif
