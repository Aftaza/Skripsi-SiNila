#ifndef SENSOR_TURBIDITY_H
#define SENSOR_TURBIDITY_H

#include <Arduino.h>

void mulaiTurbidity();
void bacaTurbidity();

int16_t ambilTurbidityADC();

String ambilStatusTurbidity();

#endif