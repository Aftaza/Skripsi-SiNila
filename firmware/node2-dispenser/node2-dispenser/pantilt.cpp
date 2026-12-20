#include "pantilt.h"
#include "config.h"
#include <ESP32Servo.h>

static Servo g_panServo;
static Servo g_tiltServo;
static int g_currentPan  = PAN_CENTER_ANGLE;
static int g_currentTilt = TILT_CENTER_ANGLE;

void pantilt_init() {
  // F-05: PAN_SERVO_PIN (GPIO12) is MTDI, an ESP32 strapping pin sampled at reset
  // to select the flash regulator voltage. Attaching the servo immediately can
  // hold the pin HIGH across a later reset and break boot. The pin can't be
  // moved (hardware fixed) and the real fix is a 10k pull-down to GND on GPIO12;
  // this delay only narrows the window by attaching well clear of boot.
  delay(250);
  g_panServo.setPeriodHertz(50);
  g_panServo.attach(PAN_SERVO_PIN, 500, 2400);
  g_tiltServo.setPeriodHertz(50);
  g_tiltServo.attach(TILT_SERVO_PIN, 500, 2400);
  pantilt_reset();
}

void pantilt_set(int pan_angle, int tilt_angle) {
  pan_angle  = constrain(pan_angle,  PAN_MIN_ANGLE,  PAN_MAX_ANGLE);
  tilt_angle = constrain(tilt_angle, TILT_MIN_ANGLE, TILT_MAX_ANGLE);
  g_panServo.write(pan_angle);
  g_tiltServo.write(tilt_angle);
  g_currentPan  = pan_angle;
  g_currentTilt = tilt_angle;
  Serial.printf("[PanTilt] Instant: Pan=%d deg Tilt=%d deg\n", pan_angle, tilt_angle);
}

void pantilt_set_slow(int pan_angle, int tilt_angle) {
  pan_angle  = constrain(pan_angle,  PAN_MIN_ANGLE,  PAN_MAX_ANGLE);
  tilt_angle = constrain(tilt_angle, TILT_MIN_ANGLE, TILT_MAX_ANGLE);

  int pan_diff  = pan_angle  - g_currentPan;
  int tilt_diff = tilt_angle - g_currentTilt;
  int steps = max(abs(pan_diff), abs(tilt_diff)) / PANTILT_STEP_DEG;
  if (steps == 0) steps = 1;

  int pan_dir  = (pan_diff  >= 0) ? PANTILT_STEP_DEG : -PANTILT_STEP_DEG;
  int tilt_dir = (tilt_diff >= 0) ? PANTILT_STEP_DEG : -PANTILT_STEP_DEG;

  for (int s = 0; s < steps; s++) {
    int np = constrain(g_currentPan  + pan_dir,  PAN_MIN_ANGLE,  PAN_MAX_ANGLE);
    int nt = constrain(g_currentTilt + tilt_dir, TILT_MIN_ANGLE, TILT_MAX_ANGLE);
    g_panServo.write(np);
    g_tiltServo.write(nt);
    g_currentPan  = np;
    g_currentTilt = nt;
    vTaskDelay(pdMS_TO_TICKS(PANTILT_STEP_DELAY_MS));
  }
  // Snap to exact target to eliminate rounding drift
  g_panServo.write(pan_angle);
  g_tiltServo.write(tilt_angle);
  g_currentPan  = pan_angle;
  g_currentTilt = tilt_angle;
  Serial.printf("[PanTilt] Slow done: Pan=%d deg Tilt=%d deg\n", pan_angle, tilt_angle);
}

void pantilt_reset() {
  pantilt_set(PAN_CENTER_ANGLE, TILT_CENTER_ANGLE);
}
