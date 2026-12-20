#include "ads_manager.h"
#ifndef MODE_UJI
#include <Arduino.h>

Adafruit_ADS1115 ads;
#endif

static SemaphoreHandle_t s_adsMutex;

void ads_manager_init() {
  s_adsMutex = xSemaphoreCreateMutex();
#ifndef MODE_UJI
  if (!ads.begin(ADS_I2C_ADDR)) {
    // F-11: was `while(1){delay(1000);}` — hang forever before WDT is even
    // initialised (setup() runs this before esp_task_wdt_init()). A transient
    // I2C glitch would then require a physical power cycle. Restart instead.
    Serial.println("[ADS] FATAL: ADS1115 tidak ditemukan di I2C 0x48. Periksa wiring SDA/SCL/VCC/GND. Restarting...");
    Serial.flush();
    delay(1000);
    ESP.restart();
  }
  ads.setGain(GAIN_ONE); // 0 hingga +4.096V, resolusi 0.125mV/bit
  Serial.println("[ADS] ADS1115 siap (GAIN_ONE, range 0-4.096V)");
#else
  Serial.println("[ADS] dinonaktifkan (firmware uji: tanpa ADS1115)");
#endif
}

#ifndef MODE_UJI
int16_t ads_read_channel(uint8_t ch) {
  xSemaphoreTake(s_adsMutex, portMAX_DELAY);
  int16_t v = ads.readADC_SingleEnded(ch);
  xSemaphoreGive(s_adsMutex);
  return v;
}
#else
int16_t ads_read_channel(uint8_t) { return 0; }
#endif

void ads_bus_lock()   { xSemaphoreTake(s_adsMutex, portMAX_DELAY); }
void ads_bus_unlock() { xSemaphoreGive(s_adsMutex); }
