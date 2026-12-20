# SiNila — ESP32 Firmware

> Jalur berkas pada dokumen ini relatif terhadap `firmware/`.

Firmware untuk tiga node ESP32 sistem pemantauan kolam bioflok **SiNila**.  
Semua node menggunakan FreeRTOS, PubSubClient (MQTT), dan ArduinoJson.

---

## Struktur Direktori

```
firmware/
  node1-water/node1-water/
    config.h         — WiFi, MQTT, pin, konstanta kalibrasi, threshold default
    ads_manager.h    — ADS1115 (A0 pH, A1 turbidity, A2 MQ135)
    sensors.h/cpp    — MQ135, pH (3-point cal), DS18B20 (air + box), turbidity, HC-SR04
    actuators.h/cpp  — Valve ISI/KURAS dan pompa sampling sidestream
    node1-water.ino  — FreeRTOS: TaskSensor | TaskMQTT | TaskActuator | TaskSampling

  node2-dispenser/node2-dispenser/
    config.h         — WiFi, MQTT, pin servo + ultrasonik, jadwal pakan
    feeder.h/cpp     — state machine IDLE→CHECK_OVERRIDE→DISPENSING→MEASURING
    node2-dispenser.ino — FreeRTOS: TaskFeeder | TaskMQTT | TaskOverride | TaskPanTilt |
                          TaskDuration | TaskSchedule | TaskScheduleTimes

  node3-camera/node3-camera/
    config.h         — WiFi, MQTT, backend HTTP, pin OV2640 AI-Thinker, IR LED
    camera.h/cpp     — esp_camera init, capture, release frame
    inference.h/cpp  — klasifikasi ikan TFLite Micro untuk burst appetite
    node3-camera.ino — FreeRTOS: TaskSnapshot | TaskDataset | TaskAppetite (Core 0) | TaskMQTT (Core 1)
```

> Struktur ini mengikuti **Arduino sketch convention** — file `.ino` wajib berada di dalam folder dengan nama yang sama.

Firmware yang sama dipakai untuk pengujian lapangan dan uji meja Bab 6. Pada konfigurasi yang ada di repositori, `#define MODE_UJI` saat ini aktif di `config.h` ketiga node; mode ini menambahkan pewaktu `[UJI] ...`, publish ke `sinila/test/<node>/uji`, dan salinan Serial ke MQTT (`serial_mqtt.h`, Node 1 dan Node 3), tanpa mengubah logika kontrol. Untuk pemakaian normal, komentari definisi tersebut sebelum *flash*. Panduan: [uji-meja-alat.md](uji-meja-alat.md). Sketch lain di `firmware/`: `node3-camera/node3-data-cam/` (pengambil dataset, [node3-data-collection.md](node3-data-collection.md)) dan `node1-water/testing/` (uji sensor per komponen milik peneliti partner).

---

## Node 1 — Water Quality

**Hardware yang dikonfigurasi firmware:** ESP32-DevKit-v1

### Pin

| Pin/kanal | GPIO/kanal | Fungsi |
|-----|------|--------|
| ADS1115 A0 | I2C `0x48` | Masukan analog pH |
| ADS1115 A1 | I2C `0x48` | Masukan analog turbidity |
| ADS1115 A2 | I2C `0x48` | Masukan analog MQ135 |
| `I2C_SDA_PIN` / `I2C_SCL_PIN` | 21 / 22 | Bus I2C ADS1115 |
| `TEMP_PIN` | 4 | DS18B20 suhu air (OneWire) |
| `BOX_TEMP_PIN` | 5 | DS18B20 suhu box panel (OneWire terpisah) |
| `TRIG_PIN` / `ECHO_PIN` | 18 / 19 | HC-SR04 pengukuran level air |
| `VALVE_ISI_PIN` | 27 | Relay valve pengisian (logika NC) |
| `VALVE_KURAS_PIN` | 14 | Relay valve pengurasan (logika NC) |
| `PUMP_FILL_PIN` / `PUMP_DRAIN_PIN` | 33 / 32 | Relay pompa sampling sidestream pH (aktif-rendah) |

Firmware saat ini tidak menginisialisasi OLED. Bacaan pH, turbidity, dan MQ135 memakai ADS1115; pada `MODE_UJI`, ADS1115 tidak dibaca.

### MQTT

| Arah | Topic | Keterangan |
|------|-------|------------|
| Publish | `sinila/node1/telemetry` | Setiap 28.800 ms (≈28,8 detik) |
| Publish | `sinila/node1/status` | LWT: `"offline"` / `"online"` |
| Subscribe | `sinila/node1/valve/command` | Buka/tutup valve ISI & KURAS |
| Subscribe | `sinila/node1/mode/command` | Set mode AUTO/MANUAL |
| Subscribe | `sinila/node1/threshold/command` | Override threshold dan timeout sequence runtime |
| Subscribe | `sinila/node1/calibration/command` | Update kalibrasi pH/MQ135 |
| Subscribe | `sinila/node1/sampling/command` | Update parameter sampling pH |
| Subscribe | `sinila/node1/pump/command` | Kendali pompa sampling manual/resume |

### Payload `sinila/node1/telemetry`

```json
{
  "node_id": "node1",
  "mq135_adc": 2048,
  "mq135_voltage": 0.256,
  "mq135_rs": 10.2,
  "mq135_ratio": 0.12,
  "ammonia_ppm": 0.45,
  "ammonia_status": "BERSIH",
  "mq135_status": "READY",
  "ph_voltage": 3.1,
  "ph_value": 7.2,
  "temperature_value": 28.1,
  "box_temperature": 32.1,
  "turbidity_adc": 2500,
  "turbidity_voltage": 0.31,
  "turbidity_status": "BERSIH",
  "water_level": 42.0,
  "water_level_valid": true,
  "drain_seq": "IDLE",
  "valve_isi_status": false,
  "valve_kuras_status": false,
  "water_mode": "AUTO",
  "status_kolam": "NORMAL",
  "ph_age_sec": 4.2,
  "ph_settled": true,
  "sampling_state": "IDLE",
  "sampling_mode": "AUTO",
  "pump_fill_status": false,
  "pump_drain_status": false
}
```

> Firmware saat ini menginisialisasi `status_kolam` sebagai `"NORMAL"`; klasifikasi Random Forest belum dijalankan. `water_level_valid` menandai sah/tidaknya pembacaan ultrasonik. Kolom sampling merekam umur/stabilitas pH, state sampling, mode sampling, dan status kedua pompa.

### Threshold Operasional (Default, dapat di-override via MQTT)

| Konstanta | Nilai | Keterangan |
|---|---|---|
| `DEFAULT_BATAS_ATAS` | 59.0 cm | Batas atas level air (tutup valve isi) |
| `DEFAULT_BATAS_BAWAH` | 50.0 cm | Batas bawah level air (tutup valve kuras) |
| `DEFAULT_BATAS_NH3` | 1.50 ppm | Threshold amonia waspada |
| `DEFAULT_BATAS_KOTOR` | 18500 ADC | Threshold turbiditas "kotor" (skala ADS1115 16-bit) |
| `DEFAULT_BATAS_BERSIH` | 20000 ADC | Threshold turbiditas "bersih" (skala ADS1115 16-bit) |
| `DEFAULT_TIMEOUT_ISI_MS` | 3.600.000 ms (1 jam) | Timeout fase pengisian otomatis |
| `DEFAULT_TIMEOUT_KURAS_MS` | 1.800.000 ms (30 menit) | Timeout fase pengurasan otomatis |

### Kalibrasi pH (3-Point)

| Konstanta | Nilai kode bawaan | Keterangan |
|---|---|---|
| `PH_V4` | 3.450 V | Tegangan ADS1115 saat buffer pH 4 |
| `PH_V7` | 3.110 V | Tegangan ADS1115 saat buffer pH 7 |
| `PH_V10` | 2.886 V | Tegangan ADS1115 saat buffer pH 10 |

Nilai ini merupakan konstanta awal pada `config.h`; firmware memberi catatan agar dikalibrasi ulang pada perangkat dengan larutan buffer.

### FreeRTOS Tasks

| Task | Core | Prioritas | Fungsi |
|------|------|-----------|--------|
| `TaskSensor` | 0 | 2 | Baca sensor, jalankan kontrol level air/sequence, perbarui cache tiap `SENSOR_INTERVAL` (5 s) |
| `TaskMQTT` | 1 | 3 | Reconnect WiFi/MQTT, publish telemetri setiap 28.800 ms, proses `mqtt.loop()` |
| `TaskActuator` | 1 | 2 | Terima `ValveCmd` dari queue dan menggerakkan valve (task queue-blocking, tidak didaftarkan ke WDT) |
| `TaskSampling` | 0 | 2 | Siklus sampling pH dan kendali pompa sidestream; task terdaftar pada WDT |

### Logika Mode AUTO

Mode `AUTO` menjalankan interlock level air berdasarkan pembacaan valid, termasuk menutup valve saat ambang yang dikonfigurasi tercapai. Sequence kuras→isi terpisah dimulai/dibatalkan melalui perintah `auto_drain` pada topic valve; start hanya diterima dalam mode `AUTO`. Firmware juga memiliki batas waktu per fase, deteksi macet valve, dan pompa sampling pH. Mode sampling otomatis dinonaktifkan oleh default `SAMPLING_AUTO_ENABLED=0`; perintah pompa manual tetap tersedia.

Default firmware pada `config.h`: `batas_atas=59 cm`, `batas_bawah=50 cm`, NH3 `1.5 ppm`, turbidity `18500/20000`, timeout isi `1 jam`, dan timeout kuras `30 menit`. Seeder presentasi menyimpan override `40/10 cm` dan timeout `3/4 jam`; nilai seeder bukan perubahan nilai default firmware.

---

## Node 2 — Auto-Feeder

**Hardware:** ESP32-DevKit-v1

### Pin

| Pin | GPIO | Fungsi |
|-----|------|--------|
| `SERVO_PIN` | 13 | Servo dispenser pakan (buka/tutup hopper) |
| `PAN_SERVO_PIN` | 12 | Servo Pan kamera (0–180°) |
| `TILT_SERVO_PIN` | 14 | Servo Tilt kamera (0–180°) |
| `TRIG_PIN` | 19 | HC-SR04 trigger (level silo pakan) |
| `ECHO_PIN` | 18 | HC-SR04 echo |

### MQTT

| Arah | Topic | Keterangan |
|------|-------|------------|
| Publish | `sinila/node2/telemetry` | Setelah setiap dispense + heartbeat 30 s |
| Publish | `sinila/node2/status` | LWT: `"offline"` / `"online"` |
| Subscribe | `sinila/node2/feed/command` | Override jadwal / trigger manual |
| Subscribe | `sinila/node2/schedule/command` | Enable/disable jadwal otomatis |
| Subscribe | `sinila/node2/schedule/times` | Terima array waktu jadwal (maks 8) |
| Subscribe | `sinila/node2/pantilt/command` | Arah servo pan/tilt kamera |
| Subscribe | `sinila/node2/duration/command` | Override durasi buka servo dispenser |
| Subscribe | `sinila/node2/angle/command` | Set sudut servo dispenser |

Node 2 tidak berlangganan telemetri Node 1; gating DO berbasis pH/suhu tidak aktif di firmware saat ini.

### Payload `sinila/node2/telemetry`

```json
{
  "node_id": "node2",
  "feed_amount": 5,
  "feed_level": 12.3,
  "override_status": false,
  "duration_seconds": 1,
  "do_estimated": 0.0,
  "do_status": "DO_AMAN",
  "gating_passed": true,
  "schedule_enabled": true,
  "ntp_synced": true
}
```

> `do_estimated`, `do_status`, `gating_passed` saat ini hardcoded — regresi DO linear dan gating condition di-defer hingga data kalibrasi tersedia.

### Jadwal Pakan

- Node 2 menyimpan hingga **8 entri jadwal** dalam array RAM (`scheduleEntries[]`).
- Waktu memakai **NTP wall-clock WIB (UTC+7)** melalui `pool.ntp.org` dan `time.nist.gov`.
- Feeder memeriksa jadwal berkala; saat slot cocok, NTP tersinkron, dan tidak ada override skip aktif, state machine memulai dispense.
- Backend mengirim ulang entri jadwal tersimpan saat koneksi MQTT backend tersambung kembali.
- Firmware tidak membatasi jadwal hanya pada rentang pagi–sore.

### Servo Dispenser

| Konstanta | Nilai | Keterangan |
|---|---|---|
| `FEED_DISPENSE_ANGLE` | 110° | Sudut default saat dispense (buka) |
| `FEED_CLOSE_ANGLE` | 90° | Sudut posisi tutup |
| `FEED_HOLD_MS` | 1000 ms | Durasi hold di posisi buka (default, dapat di-override) |
| `FEED_MEASURE_SAMPLES` | 3 | Jumlah sampel ultrasonik untuk pengukuran median |

### State Machine Feeder

```
IDLE ──(jadwal tiba / manual)──► CHECK_OVERRIDE
                                       │
                           ┌───────────┴───────────┐
                      override ON             override OFF
                           │                       │
                         IDLE                 DISPENSING
                         (skip)                    │
                                              MEASURING
                                                   │
                                                 IDLE
```

### FreeRTOS Tasks

| Task | Core | Prioritas | Fungsi |
|------|------|-----------|--------|
| `TaskFeeder` | 1 | 2 | Jalankan `feeder_tick()` setiap 1 s |
| `TaskMQTT` | 1 | 3 | Reconnect, publish telemetri, heartbeat, `mqtt.loop()` |
| `TaskOverride` | 1 | 2 | Terima `OverrideCmd` dari queue — **tidak didaftarkan ke WDT** |
| `TaskPanTilt` | 1 | 2 | Terima `PanTiltCmd` dari queue, gerakkan servo pan/tilt |
| `TaskDuration` | 1 | 2 | Terima `DurationCmd` dari queue, update FEED_HOLD_MS |
| `TaskSchedule` | 1 | 2 | Terima `ScheduleCmd` (enable/disable) dari queue |
| `TaskAngle` | 1 | 2 | Terima `AngleCmd`, update sudut servo dispenser |
| `TaskScheduleTimes` | 1 | 2 | Terima array jadwal dari queue, update `scheduleEntries[]` |

---

## Node 3 — Edge Vision (ESP32-CAM)

**Hardware:** ESP32-CAM AI-Thinker (OV2640)

### Pin

| Pin | GPIO | Fungsi |
|-----|------|--------|
| `IR_LED_PIN` | 13 | Gate MOSFET → LED IR (aktif HIGH saat capture jika di-enable) |
| OV2640 | 0,26,27,35,34,39,36,21,19,18,5,25,23,22 | Kamera (pin bawaan AI-Thinker — jangan diubah) |

> **Penting:** GPIO 13 aktif selama capture bila IR LED di-enable melalui `sinila/node3/cv/control` (default firmware: enabled). Firmware memberi jeda stabilisasi 200 ms setelah menyalakan LED, lalu mematikannya segera setelah capture dan sebelum upload; durasi HIGH mencakup waktu capture, bukan hanya 200 ms.

### MQTT

| Arah | Topic | Keterangan |
|------|-------|------------|
| Publish | `sinila/node3/cv/appetite` | Hasil burst inferensi ikan TFLite dari Node 3; backend menghitung ulang skor jika probabilitas frame tersedia |
| Backend publish | `sinila/node3/cv/leftover` | Hasil inferensi sisa pakan ONNX di backend setelah snapshot dianalisis; bukan publisher firmware Node 3 |
| Publish | `sinila/node3/snapshot/done` | Konfirmasi upload JPEG ke backend |
| Publish | `sinila/node3/dataset/done` | Konfirmasi selesai sesi batch |
| Publish | `sinila/node3/status` | LWT: `"offline"` / `"online"` |
| Subscribe | `sinila/node3/snapshot/command` | Perintah ambil snapshot tunggal |
| Subscribe | `sinila/node3/cv/control` | Kontrol IR LED (`{ir_led_enabled: bool}`) |
| Subscribe | `sinila/node3/cv/command` | Memicu burst appetite (`{phase: "appetite", session_id, frames?, interval_ms?}`) |
| Subscribe | `sinila/node3/dataset/command` | Mulai batch dataset (`{count, interval_ms, session_id}`) |

### Payload `sinila/node3/cv/appetite`

Node 3 menjalankan model TFLite untuk memperoleh probabilitas ikan per frame dan mengagregasikannya menjadi skor burst. Payload mencakup hasil edge serta probabilitas mentah; backend menghitung ulang skor/confidence dari `probs` memakai ambang tersimpan sebelum menyimpan hasil.

```json
{
  "node_id": "node3",
  "score": "SEDANG",
  "confidence": 0.75,
  "session_id": "20260519T075500",
  "probs": [0.12, 0.48, 0.21],
  "tau": 0.3
}
```

### Payload `sinila/node3/cv/leftover`

Topik kompatibilitas yang dipublikasikan **backend**, bukan firmware. Backend menjalankan model ONNX sisa pakan pada snapshot yang diunggah Node 3.

```json
{ "node_id": "node3", "detected": false, "coverage_percent": 0.0 }
```

### Payload `sinila/node3/snapshot/done`

```json
{
  "node_id": "node3",
  "session_id": "20260519T143022",
  "status": "uploaded",
  "storage": "backend"
}
```

### Payload `sinila/node3/dataset/done`

```json
{
  "node_id": "node3",
  "session_id": "dataset_20260519",
  "total_captured": 10
}
```


### Alur Snapshot Tunggal

```
Terima TOPIC_SNAPSHOT_CMD
        │
        ▼
IR LED ON (GPIO 13 HIGH) ← hanya jika `ir_led_enabled` aktif
        │
   delay 200ms
        │
        ▼
camera_capture() via OV2640
        │
IR LED OFF (GPIO 13 LOW) ← segera, sebelum upload
        │
        ▼
HTTP POST multipart/form-data ke /api/snapshot/upload
   + field dari firmware saat ini: `node_id`, `mode=DAY`, `trigger=manual`, `session_id` (jika ada); firmware tidak mengirim `ph_value`, `temperature_value`, atau `uploaded_at`
        │
   ┌────┴────┐
berhasil   gagal
   │          │
status=     status=
"uploaded"  "failed"
        │
        ▼
Publish snapshot/done. Inferensi appetite berjalan terpisah melalui `sinila/node3/cv/command`; inferensi leftover dijalankan backend secara asinkron setelah JPEG diterima jika fitur diaktifkan.
```

### Alur Dataset Batch

```
Terima TOPIC_DATASET_CMD {count, interval_ms, session_id}
        │
        ▼
Loop count kali:
  ├── Snapshot (alur seperti di atas, dengan session_id)
  ├── Publish snapshot/done
  └── Tunggu interval_ms (min 2000ms — thermal safety)
        │
        ▼
Publish dataset/done {total_captured}
```

> Firmware menegakkan jeda minimum 2000 ms antar-snapshot untuk memberi waktu pendinginan IR LED. Interval yang lebih pendek pada perintah MQTT langsung dinaikkan menjadi 2000 ms.

### HTTP Upload ke Backend

| Setting | Nilai |
|---|---|
| `BACKEND_HOST` | `192.168.8.100` (nilai di `config.h`; sesuaikan dengan alamat backend saat deploy) |
| `BACKEND_PORT` | `80` |
| `SNAPSHOT_UPLOAD_PATH` | `/api/snapshot/upload` |
| `JPEG_QUALITY` | `10` (0=best, 63=worst) |

### FreeRTOS Tasks

| Task | Core | Prioritas | Fungsi |
|------|------|-----------|--------|
| `TaskSnapshot` | 0 | 2 | Handle snapshot tunggal: IR LED → capture → upload → publish |
| `TaskDataset` | 0 | 1 | Handle batch dataset collection dan cooldown antar-capture |
| `TaskAppetite` | 0 | 2 | Burst capture grayscale dan inferensi klasifikasi ikan TFLite Micro |
| `TaskMQTT` | 1 | 3 | Reconnect WiFi/MQTT dan `mqtt.loop()`; tidak menerbitkan telemetri periodik |

> Kamera dikerjakan di Core 0 sesuai rekomendasi Espressif untuk `esp_camera`.

---

## Batas keselamatan yang diterapkan firmware

| Batas | Perilaku aktual |
|---|---|
| **Valve NC** | `VALVE_CLOSED` bernilai `HIGH` dan kedua valve diinisialisasi tertutup. |
| **WDT** | Ketiga firmware mengonfigurasi timeout 15.000 ms dengan panic aktif. Task terdaftar secara eksplisit; worker yang menunggu command tanpa batas pada queue tidak didaftarkan agar penantian normal tidak memicu WDT. |
| **LWT** | Setiap node mendaftarkan LWT `"offline"` saat koneksi dan menerbitkan `"online"` setelah tersambung. |
| **IR LED Node 3** | LED dipaksa LOW segera setelah capture, termasuk saat capture gagal, dan sebelum upload. Firmware menegakkan jeda minimum 2000 ms pada batch dataset langsung. |
| **Valve Node 1** | Perintah buka-valve tunggal menutup valve yang lain terlebih dahulu. Jika perintah meminta kedua valve terbuka, firmware memakai `valve_sifon_set()` dan membuka keduanya untuk mode sifon; pengaman waktu maksimum tetap berlaku. |

---

## Pola FreeRTOS Bersama

- MQTT callback: pakai `strcmp(topic, ...)` bukan `String(topic) ==` — hindari heap allocation di callback.
- `serializeJson(doc, buf, sizeof(buf))` — selalu sertakan size limit.
- `esp_task_wdt_reset()` di dalam loop polling `wifi_connect()` — cegah WDT fire saat koneksi lambat.
- Reconnect: pakai timer terpisah (`lastWifiReconnect` dan `lastMqttReconnect`) — jangan satu timer shared.
- `loop()` selalu `vTaskDelete(NULL)` — hapus Arduino loop task.

---

## Fitur yang Di-defer

| Fitur | Node | Syarat |
|-------|------|--------|
| Random Forest pengurasan | Node 1 | Butuh dataset kualitas air berlabel |
| Regresi DO linear + gating condition | Node 2 | Butuh data kalibrasi pH/suhu vs DO aktual |

| OTA otomatis pada node | Semua | Firmware tidak mengunduh/memasang otomatis; backend hanya menyediakan endpoint unduh berkas |
| WiFiManager / NVS credentials | Semua | Di-defer |

---

## Pre-Flash Checklist

Sebelum upload ke hardware, edit `config.h` masing-masing node. Konfigurasi yang ada di repo berisi nilai jaringan demo/proyek, bukan placeholder; sesuaikan ke WiFi, broker, dan backend yang akan digunakan:

```cpp
#define WIFI_SSID      "GANTI_SSID_WIFI"
#define WIFI_PASSWORD  "GANTI_PASSWORD_WIFI"
#define MQTT_BROKER    "192.168.x.x"   // IP broker Mosquitto
```

Node 3 tambahan — edit juga:
```cpp
#define BACKEND_HOST   "192.168.x.x"   // IP backend (sama dengan MQTT_BROKER)
#define BACKEND_PORT   80
```

**Node 3 (ESP32-CAM AI-Thinker):** Upload memerlukan FTDI adapter. Hubungkan GPIO0 ke GND saat flash, lepas setelah upload, lalu tekan RESET.

---

## Library Dependencies

| Library | Node | Catatan |
|---------|------|---------|
| `PubSubClient` | 1, 2, 3 | MQTT client |
| `ArduinoJson` | 1, 2, 3 | JSON serialize/deserialize |
| `esp_task_wdt` | 1, 2, 3 | Hardware Watchdog Timer |
| `DallasTemperature` | 1 | DS18B20 (air + box) |
| `OneWire` | 1 | Bus protocol DS18B20 |
| `MQ135` | 1 | Sensor gas amonia |
| `Adafruit_ADS1X15` | 1 | Driver ADS1115 untuk input analog pH, turbidity, dan MQ135 |
| `ESP32Servo` | 2 | Kontrol servo dispenser + pan/tilt |
| `HTTPClient` | 3 | HTTP POST JPEG ke backend |
| `esp_camera` | 3 | Driver kamera OV2640 (bawaan ESP32 Arduino core) |
| `tflm_esp32` | 3 | Runtime TensorFlow Lite Micro untuk klasifikasi ikan |
