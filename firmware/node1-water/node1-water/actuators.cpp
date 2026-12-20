#include "actuators.h"
#include "config.h"

// Track WHEN each valve was opened (0 = closed) — sensor-independent backstop
// against a stuck-open valve / failed ultrasonic. Same pattern as
// s_pump_fill_on / s_pump_drain_on below.
static unsigned long s_valve_isi_open_ms   = 0;
static unsigned long s_valve_kuras_open_ms = 0;

void actuators_init() {
  pinMode(VALVE_ISI_PIN, OUTPUT);
  pinMode(VALVE_KURAS_PIN, OUTPUT);
  // NC solenoid: default CLOSED for safety (SRS Section 6.1)
  digitalWrite(VALVE_ISI_PIN, VALVE_CLOSED);
  digitalWrite(VALVE_KURAS_PIN, VALVE_CLOSED);
  s_valve_isi_open_ms   = 0;
  s_valve_kuras_open_ms = 0;
}

void valve_isi_set(bool open) {
  if (open) {
    // Mutual exclusion: ensure kuras is closed before opening isi
    digitalWrite(VALVE_KURAS_PIN, VALVE_CLOSED);
    s_valve_kuras_open_ms = 0;
    delay(500); // Wait for relay state to stabilize
  }
  digitalWrite(VALVE_ISI_PIN, open ? VALVE_OPEN : VALVE_CLOSED);
  s_valve_isi_open_ms = open ? millis() : 0;
  Serial.printf("[VALVE-ISI] %s\n", open ? "OPEN" : "CLOSED");
}

void valve_kuras_set(bool open) {
  if (open) {
    // Mutual exclusion: ensure isi is closed before opening kuras
    digitalWrite(VALVE_ISI_PIN, VALVE_CLOSED);
    s_valve_isi_open_ms = 0;
    delay(500); // Wait for relay state to stabilize
  }
  digitalWrite(VALVE_KURAS_PIN, open ? VALVE_OPEN : VALVE_CLOSED);
  s_valve_kuras_open_ms = open ? millis() : 0;
  Serial.printf("[VALVE-KURAS] %s\n", open ? "OPEN" : "CLOSED");
}

void valve_sifon_set(bool open) {
  // Sifon: buka kedua katup serentak tanpa mutual exclusion (teknik ganti air suhu stabil)
  digitalWrite(VALVE_ISI_PIN,   open ? VALVE_OPEN : VALVE_CLOSED);
  digitalWrite(VALVE_KURAS_PIN, open ? VALVE_OPEN : VALVE_CLOSED);
  s_valve_isi_open_ms   = open ? millis() : 0;
  s_valve_kuras_open_ms = open ? millis() : 0;
  Serial.printf("[VALVE-SIFON] %s\n", open ? "OPEN" : "CLOSED");
}

bool valve_isi_get() {
  return digitalRead(VALVE_ISI_PIN) == VALVE_OPEN;
}

bool valve_kuras_get() {
  return digitalRead(VALVE_KURAS_PIN) == VALVE_OPEN;
}

bool valve_open_too_long() {
  unsigned long now = millis();
  if (s_valve_isi_open_ms   != 0 && (now - s_valve_isi_open_ms)   >= VALVE_MAX_OPEN_MS) return true;
  if (s_valve_kuras_open_ms != 0 && (now - s_valve_kuras_open_ms) >= VALVE_MAX_OPEN_MS) return true;
  return false;
}

// ─── Sidestream sampling pumps ────────────────────────────────────────────────
// Internal state tracking avoids re-asserting the relay (and its settle delay)
// every TaskSampling poll, and is the source of truth for the get() helpers.
static bool s_pump_fill_on  = false;
static bool s_pump_drain_on = false;

void pumps_init() {
  pinMode(PUMP_FILL_PIN,  OUTPUT);
  pinMode(PUMP_DRAIN_PIN, OUTPUT);
  // Failsafe: both pumps OFF at boot (matches NC valve convention)
  digitalWrite(PUMP_FILL_PIN,  PUMP_OFF);
  digitalWrite(PUMP_DRAIN_PIN, PUMP_OFF);
  s_pump_fill_on  = false;
  s_pump_drain_on = false;
}

void pump_fill_set(bool on) {
  if (on == s_pump_fill_on) return;            // no change → no relay chatter
  if (on && s_pump_drain_on) {                 // mutual exclusion: drain off first
    digitalWrite(PUMP_DRAIN_PIN, PUMP_OFF);
    s_pump_drain_on = false;
    delay(300);                                // relay settle
  }
  digitalWrite(PUMP_FILL_PIN, on ? PUMP_ON : PUMP_OFF);
  s_pump_fill_on = on;
  Serial.printf("[PUMP-FILL] %s\n", on ? "ON" : "OFF");
}

void pump_drain_set(bool on) {
  if (on == s_pump_drain_on) return;
  if (on && s_pump_fill_on) {                  // mutual exclusion: fill off first
    digitalWrite(PUMP_FILL_PIN, PUMP_OFF);
    s_pump_fill_on = false;
    delay(300);
  }
  digitalWrite(PUMP_DRAIN_PIN, on ? PUMP_ON : PUMP_OFF);
  s_pump_drain_on = on;
  Serial.printf("[PUMP-DRAIN] %s\n", on ? "ON" : "OFF");
}

void pumps_all_off() {
  if (s_pump_fill_on)  { digitalWrite(PUMP_FILL_PIN,  PUMP_OFF); s_pump_fill_on  = false; }
  if (s_pump_drain_on) { digitalWrite(PUMP_DRAIN_PIN, PUMP_OFF); s_pump_drain_on = false; }
}

bool pump_fill_get()  { return s_pump_fill_on; }
bool pump_drain_get() { return s_pump_drain_on; }
