#pragma once
// Uji meja: salin semua output Serial ke buffer, lalu task MQTT mengirimnya
// per baris ke TOPIC_LOG. Log terbaca lewat WiFi saat board terpasang di PCB tanpa USB.
// Diaktifkan lewat config.h: setelah header ini, `Serial` di semua file = SerialLog.
// Log sebelum restart (sebelum WiFi tersambung) tidak pernah terkirim.
#include <Arduino.h>

#undef Serial  // core ESP32: Serial = makro ke Serial0

class SerialTee : public Print {
 public:
  void begin(unsigned long baud) { Serial0.begin(baud); }
  void flush() { Serial0.flush(); }
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t* b, size_t n) override {
    Serial0.write(b, n);
    portENTER_CRITICAL(&mux_);
    for (size_t i = 0; i < n && count_ < sizeof(buf_); i++) {  // penuh: byte baru dibuang
      buf_[(head_ + count_) % sizeof(buf_)] = b[i];
      count_++;
    }
    portEXIT_CRITICAL(&mux_);
    return n;
  }
  // Ambil satu baris utuh (tanpa '\n'), atau potongan cap-1 byte bila baris terlalu panjang.
  // Return 0 bila belum ada baris lengkap.
  size_t popLine(char* out, size_t cap) {
    size_t len = 0, take = 0;
    portENTER_CRITICAL(&mux_);
    for (size_t i = 0; i < count_; i++) {
      if (buf_[(head_ + i) % sizeof(buf_)] == '\n') { len = i; take = i + 1; break; }
      if (i + 1 >= cap - 1) { len = take = i + 1; break; }
    }
    for (size_t i = 0; i < len; i++) out[i] = buf_[(head_ + i) % sizeof(buf_)];
    head_ = (head_ + take) % sizeof(buf_);
    count_ -= take;
    portEXIT_CRITICAL(&mux_);
    if (len && out[len - 1] == '\r') len--;
    out[len] = 0;
    return take ? (len ? len : popLine(out, cap)) : 0;  // baris kosong dilewati
  }

 private:
  char buf_[4096];
  size_t head_ = 0, count_ = 0;
  portMUX_TYPE mux_ = portMUX_INITIALIZER_UNLOCKED;
};

inline SerialTee SerialLog;
#define Serial SerialLog
