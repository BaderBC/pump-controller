#include <Arduino.h>

#include "config.hpp"
#include "diagnostics.hpp"
#include "lcd.hpp"
#include "log.hpp"
#include "network.hpp"
#include "temperature.hpp"
#include "watchdog.hpp"
#include "web.hpp"

// Task layout (all on core 1; the Wi-Fi stack runs on core 0):
//   temperature  prio 5  - reads sensors, drives the pump relay. Never touches the network.
//   display      prio 3  - owns the LCD and the touch button.
//   network      prio 2  - Wi-Fi + reporting to the backend. Allowed to block on I/O.
//   loop()       prio 1  - supervisor: flushes logs, feeds the RTC watchdog, handles restarts.

namespace {

void startTask(TaskFunction_t function, const char *name, uint32_t stackBytes, UBaseType_t priority) {
    if (xTaskCreatePinnedToCore(function, name, stackBytes, nullptr, priority, nullptr, 1) != pdPASS) {
        logf("FATAL: could not create task %s", name);
        requestRestart("task creation failed");
    }
}

void restartNow(const char *reason) {
    logf("Restarting: %s", reason);
    logFlush();
    Serial.flush();
    vTaskDelay(pdMS_TO_TICKS(500)); // let a pending HTTP response / WebSerial message go out
    ESP.restart();
}

void superviseRtcWatchdog() {
    static bool warned = false;
    if (diagnosticsMsSinceHeartbeat(TaskId::Temperature) < config::TEMPERATURE_STALE_MS) {
        watchdogFeedRtc();
        warned = false;
    } else if (!warned) {
        warned = true;
        logf("Temperature task stalled - letting the RTC watchdog reset the chip");
    }
}

} // namespace

void setup() {
    Serial.begin(115200);
    logInit();

    // Pump off first, before anything that can take time or fail.
    temperatureSetup();

    watchdogSetup();
    watchdogSubscribeCurrentTask(); // the Arduino loop task
    diagnosticsInit();

    logf("Pump controller %s booting, reset reason: %s, boot #%lu", config::DEVICE_VERSION,
         resetReasonName(diagnosticsResetReason()), (unsigned long)diagnosticsBootCount());

    lcdSetup();
    networkSetup();
    webSetup();

    startTask(temperatureTask, "temperature", 4096, 5);
    startTask(displayTask, "display", 4096, 3);
    startTask(networkTask, "network", 10240, 2);
}

void loop() {
    logFlush();
    watchdogFeed();
    superviseRtcWatchdog();
    diagnosticsHeartbeat(TaskId::Supervisor);

    if (const char *reason = pendingRestartReason()) {
        restartNow(reason);
    }

    vTaskDelay(pdMS_TO_TICKS(100));
}
