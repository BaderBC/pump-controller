#include <Arduino.h>
#include <WiFi.h>
#include "esp_task_wdt.h"

#include "./state.hpp"
#include "./ota.hpp"
#include "./wifi.hpp"
#include "./lcd.hpp"
#include "./temperature.hpp"

SemaphoreHandle_t wifiMutex;

[[noreturn]] void scanTemperatureTask(void *pvParameters) {
    while (true) {
        scanTemperature();
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

[[noreturn]] void buttonPressTask(void *pvParameters) {
    while (true) {
        // if the button is pressed, wait for a second before checking again:
        if(isButtonPressed()) {
            vTaskDelay(250 / portTICK_PERIOD_MS);
        }
        vTaskDelay(100 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

[[noreturn]] void lcdPrintTask(void *pvParameters) {
    while (true) {
        lcdPrint(false);
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

[[noreturn]] void sendInfoThroughWifiTask(void *pvParameters) {
    while (true) {
        if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(1000))) {
            sendInfoThroughWifi();
            xSemaphoreGive(wifiMutex);
        }
        vTaskDelay(5000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

[[noreturn]] void connectToNetworkIfDisconnectedTask(void *pvParameters) {
    while (true) {
        if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(2000))) {
            if (WiFi.status() != WL_CONNECTED) {
                WiFi.disconnect();
                connectToBestNetwork();

                const unsigned long startAttemptTime = millis();
                while (WiFi.status() != WL_CONNECTED && millis() - startAttemptTime < 30000) {
                    vTaskDelay(500 / portTICK_PERIOD_MS);
                    esp_task_wdt_reset();
                }
            }
            xSemaphoreGive(wifiMutex);
        }
        vTaskDelay(5000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

// restart the device every 1 hour to prevent memory leaks (only if pump is down):
void restartDeviceTask(void *pvParameters) {
    // if the device was restarted by the watchdog, it means that the watchdog
    // is working properly, so we should not restart the device manually:
    // In the future, delete this task or replace condition with `true` statement
    while (!wasRestartedByWatchdog) {
        vTaskDelay(3600 * 1000 / portTICK_PERIOD_MS);
        ESP.restart();
    }
}

[[noreturn]] void webServerTask(void *pvParameters) {
    while (true) {
        if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(50))) {
            webServer.handleClient();
            xSemaphoreGive(wifiMutex);
        }
        vTaskDelay(pdMS_TO_TICKS(1));
        esp_task_wdt_reset();
    }
}

[[noreturn]] void lcdCleanupTask(void *pvParameters) {
    while (true) {
        // Wait for 5 minutes (300 seconds)
        vTaskDelay(300 * 1000 / portTICK_PERIOD_MS);
        
        // Perform LCD cleanup and reprint
        lcdPrint(true);
        
        esp_task_wdt_reset();
    }
}

void setup() {
    Serial.begin(115200);

    wifiMutex = xSemaphoreCreateMutex();

    pinMode(RELAY_PIN, OUTPUT);

    // by default enable to so the hysteresis won't prevent the relay from turning on at startup
    setRelayState(true);

    setupSensors();

    lcd.init();
    lcd.setCursor(0, 0);
    lcd.print("Piec:   ....C  O");
    lcd.setCursor(0, 1);
    lcd.print("Boiler: ....C  N");

    const esp_reset_reason_t restartReason = esp_reset_reason();
    wasRestartedByWatchdog = restartReason == ESP_RST_TASK_WDT || restartReason == ESP_RST_WDT;

    esp_task_wdt_config_t wdt_config = {
        .timeout_ms = 10000, // 10 seconds
        .idle_core_mask = (1 << 0) | (1 << 1), // Watchdog for both cores
        .trigger_panic = true, // Trigger panic on watchdog timeout
    };
    esp_task_wdt_init(&wdt_config);
    esp_task_wdt_add(nullptr); // Add the main task to watchdog

    // CORE 0:
    xTaskCreatePinnedToCore(buttonPressTask, "monitorButtonPress", 4096, nullptr, 0, nullptr, 0);
    xTaskCreatePinnedToCore(restartDeviceTask, "restartDevice", 4096, nullptr, 1, nullptr, 0);

    if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(5000))) {
        connectToBestNetwork();
        otaSetup();
        xSemaphoreGive(wifiMutex);
    }

    // CORE 1:
    xTaskCreatePinnedToCore(scanTemperatureTask, "monitorTemperature", 4096, nullptr, 5, nullptr, 1);
    xTaskCreatePinnedToCore(connectToNetworkIfDisconnectedTask, "connectToNetworkIfDisconnected", 2048, nullptr, 4, nullptr, 1);
    xTaskCreatePinnedToCore(lcdPrintTask, "lcdPrint", 3072, nullptr, 3, nullptr, 1);
    xTaskCreatePinnedToCore(webServerTask, "webServer", 8192, nullptr, 2, nullptr, 1);
    xTaskCreatePinnedToCore(sendInfoThroughWifiTask, "sendInfoThroughWifi", 8192, nullptr, 1, nullptr, 1);
    xTaskCreatePinnedToCore(lcdCleanupTask, "lcdCleanup", 2048, nullptr, 1, nullptr, 1);
    
    // Reset watchdog after setup is complete
    esp_task_wdt_reset();
}

void loop() {}
