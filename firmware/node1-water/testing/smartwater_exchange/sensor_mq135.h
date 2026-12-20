#ifndef SENSOR_MQ135_H
#define SENSOR_MQ135_H

#include <Arduino.h>

void mulaiMQ135();
void bacaMQ135();

float ambilNH3();

int16_t ambilMQADC();

float ambilMQRS();
float ambilMQRatio();

String ambilStatusNH3();

#endif