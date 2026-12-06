#include "temperature.hpp"

#include <Arduino.h>
#include <DallasTemperature.h>
#include <OneWire.h>

#include "config.hpp"
#include "diagnostics.hpp"
#include "log.hpp"
#include "state.hpp"
#include "watchdog.hpp"

namespace {

OneWire furnaceBus(config::FURNACE_SENSOR_PIN);
OneWire boilerBus(config::BOILER_SENSOR_PIN);

DallasTemperature furnaceSensors(&furnaceBus);
DallasTemperature boilerSensors(&boilerBus);

constexpr uint32_t ERROR_LOG_INTERVAL_MS = 30 * 1000;
uint32_t lastErrorLogMs = 0;

bool isValidReading(float c) {
    return c != DEVICE_DISCONNECTED_C && !isnan(c);
}

void controlPump(float furnaceC, float boilerC) {
    // Out of the working range: keep the pump off.
    if (furnaceC <= config::MIN_FURNACE_TEMP_C || furnaceC >= config::MAX_FURNACE_TEMP_C) {
        setRelayState(false);
        return;
    }

    const float difference = furnaceC - boilerC;
    if (difference >= config::HYSTERESIS_ON_C) {
        setRelayState(true);
    } else if (difference <= config::HYSTERESIS_OFF_C) {
        setRelayState(false);
    }
    // In between: keep the current state (hysteresis).
}

void readAndControl() {
    const float furnaceC = furnaceSensors.getTempCByIndex(0);
    const float boilerC = boilerSensors.getTempCByIndex(0);

    if (!isValidReading(furnaceC) || !isValidReading(boilerC)) {
        ++sensorErrorCount;
        if (millis() - lastErrorLogMs > ERROR_LOG_INTERVAL_MS) {
            lastErrorLogMs = millis();
            logf("Sensor read failed (furnace ok: %d, boiler ok: %d, total errors: %lu) - keeping pump state",
                 isValidReading(furnaceC), isValidReading(boilerC), (unsigned long)sensorErrorCount.load());
        }
        return;
    }

    furnaceTemperatureC = furnaceC;
    boilerTemperatureC = boilerC;
    hasValidReading = true;
    controlPump(furnaceC, boilerC);
}

} // namespace

void setRelayState(const bool enableRelay) {
    if (isRelayOn.exchange(enableRelay) != enableRelay) {
        logf("Pump %s", enableRelay ? "ON" : "OFF");
    }
    digitalWrite(config::RELAY_PIN, enableRelay ? LOW : HIGH); // active LOW
}

void temperatureSetup() {
    digitalWrite(config::RELAY_PIN, HIGH); // set the level before enabling the output, so the relay never blips on
    pinMode(config::RELAY_PIN, OUTPUT);
    setRelayState(false);

    furnaceSensors.begin();
    boilerSensors.begin();
    // Start both conversions at once and wait ourselves, instead of blocking 750 ms per sensor.
    furnaceSensors.setWaitForConversion(false);
    boilerSensors.setWaitForConversion(false);
    logf("Sensors found - furnace: %u, boiler: %u", furnaceSensors.getDeviceCount(), boilerSensors.getDeviceCount());
}

void temperatureTask(void *) {
    watchdogSubscribeCurrentTask();

    for (;;) {
        furnaceSensors.requestTemperatures();
        boilerSensors.requestTemperatures();
        vTaskDelay(pdMS_TO_TICKS(config::DS18B20_CONVERSION_MS));

        readAndControl();

        diagnosticsHeartbeat(TaskId::Temperature);
        watchdogFeed();
        vTaskDelay(pdMS_TO_TICKS(200));
    }
}
