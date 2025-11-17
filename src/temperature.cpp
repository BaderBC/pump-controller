#include <Arduino.h>
#include <DallasTemperature.h>
#include <OneWire.h>
#include "esp_task_wdt.h"

#include "./state.hpp"
#include "./temperature.hpp"

#include <WebSerialLite.h>

OneWire oneWireFurnace(THERMOMETER_FURNACE_PIN);
OneWire oneWireBoiler(THERMOMETER_BOILER_PIN);

DallasTemperature furnaceSensors(&oneWireFurnace);
DallasTemperature boilerSensors(&oneWireBoiler);


void setupSensors() {
    furnaceSensors.begin();
    WebSerial.println("DS18B20 Temperature Sensors Initialized.");
    boilerSensors.begin();
    WebSerial.println("DS18B20 Temperature Sensors Initialized.");
}

void scanTemperature() {
    furnaceSensors.requestTemperatures();
    boilerSensors.requestTemperatures();
    const float uncheckedFurnaceTemperatureC = furnaceSensors.getTempCByIndex(0);
    const float uncheckedBoilerTemperatureC = boilerSensors.getTempCByIndex(0);

    if (uncheckedFurnaceTemperatureC == DEVICE_DISCONNECTED_C || uncheckedBoilerTemperatureC == DEVICE_DISCONNECTED_C) {
        WebSerial.println("Error: Could not read temperature from sensors.");
        return;
    }
    // After ensuring that the temperature is valid, we can update the global variables:
    furnaceTemperatureC = uncheckedFurnaceTemperatureC;
    boilerTemperatureC = uncheckedBoilerTemperatureC;

    // if the temperature is out of range, turn off the relay:
    if (furnaceTemperatureC <= MIN_TEMPERATURE || furnaceTemperatureC >= MAX_TEMPERATURE) {
        setRelayState(false);
        return;
    }

    const float temperatureDifference = furnaceTemperatureC - boilerTemperatureC;
    if (temperatureDifference >= TEMP_HYSTERESIS_ON) {
        setRelayState(true);
    }
    else if (temperatureDifference <= TEMP_HYSTERESIS_OFF) {
        setRelayState(false);
    }
    
    // Reset watchdog after successful temperature check
    esp_task_wdt_reset(); // Reset watchdog - task is now registered
}

void setRelayState(const bool enableRelay) {
    isRelayOn = enableRelay;
    if (enableRelay) {
        digitalWrite(RELAY_PIN, LOW);
    }
    else {
        digitalWrite(RELAY_PIN, HIGH);
    }
}
