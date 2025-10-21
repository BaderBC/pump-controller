#pragma once

#define RELAY_PIN 5

#define THERMOMETER_FURNACE_PIN 18
#define THERMOMETER_BOILER_PIN 19

#define MIN_TEMPERATURE 25
#define MAX_TEMPERATURE 90
#define TEMP_HYSTERESIS_ON 1
#define TEMP_HYSTERESIS_OFF (-0.5)

void setupSensors();
void scanTemperature();
void setRelayState(bool enableRelay);
