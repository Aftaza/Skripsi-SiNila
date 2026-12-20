#pragma once
#include <Arduino.h>

struct PanTiltCmd {
  int pan_angle;   // 0-180
  int tilt_angle;  // 0-180
};

void pantilt_init();
void pantilt_set(int pan_angle, int tilt_angle);            // instant move — for reset only
void pantilt_set_slow(int pan_angle, int tilt_angle);       // sweep 5 deg/20ms — for camera control
void pantilt_reset();   // move to CENTER angles (instant)
