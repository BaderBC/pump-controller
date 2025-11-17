#include <Arduino.h>
#include <WiFi.h>
#include "esp_task_wdt.h"

#include "./state.hpp"
#include "./ota.hpp"
#include "./wifi.hpp"
#include "./lcd.hpp"
#include "./temperature.hpp"
#include "./debug.hpp"

#include <WebSerialLite.h>

SemaphoreHandle_t wifiMutex;

// Task handles for watchdog registration
TaskHandle_t temperatureTaskHandle = nullptr;
TaskHandle_t buttonTaskHandle = nullptr;
TaskHandle_t wifiTaskHandle = nullptr;
TaskHandle_t wifiConnectTaskHandle = nullptr;

[[noreturn]] void scanTemperatureTask(void *pvParameters) {
    while (true) {
        scanTemperature();
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset(); // Reset watchdog - task is now registered
        debug_heartbeat(DebugTaskId::Temperature, temperatureTaskHandle);
    }
}

[[noreturn]] void buttonPressTask(void *pvParameters) {
    while (true) {
        // if the button is pressed, wait for a second before checking again:
        if(isButtonPressed()) {
            vTaskDelay(250 / portTICK_PERIOD_MS);
        }
        vTaskDelay(100 / portTICK_PERIOD_MS);
        esp_task_wdt_reset(); // Reset watchdog - task is now registered
        debug_heartbeat(DebugTaskId::Button, buttonTaskHandle);
    }
}

[[noreturn]] void lcdPrintTask(void *pvParameters) {
    while (true) {
        lcdPrint(false);
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        // esp_task_wdt_reset(); // Removed - task not registered with watchdog
        debug_heartbeat(DebugTaskId::LcdPrint, nullptr);
    }
}

[[noreturn]] void sendInfoThroughWifiTask(void *pvParameters) {
    while (true) {
        if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(1000))) {
            sendInfoThroughWifi();
            xSemaphoreGive(wifiMutex);
        }
        vTaskDelay(5000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset(); // Reset watchdog - task is now registered
        debug_heartbeat(DebugTaskId::WifiSend, wifiTaskHandle);
    }
}

[[noreturn]] void connectToNetworkIfDisconnectedTask(void *pvParameters) {
    while (true) {
        if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(2000))) {
            if (WiFi.status() != WL_CONNECTED) {
                // just for the testing reasons, a quick fix to remove if helped:
                ESP.restart();
                
                // end of that
                WiFi.disconnect();
                connectToBestNetwork();

                int attempts = 0;
                const unsigned long startAttemptTime = millis();

                while (WiFi.status() != WL_CONNECTED && millis() - startAttemptTime < 5000) {
                    vTaskDelay(500 / portTICK_PERIOD_MS);
                    attempts++;
                    esp_task_wdt_reset();
                    // if took more than 1 minute, restart the device
                    if (attempts > 12) ESP.restart();
                }
            }
            xSemaphoreGive(wifiMutex);
        }
        vTaskDelay(5000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset(); // Reset watchdog - task is now registered
        debug_heartbeat(DebugTaskId::WifiConnect, wifiConnectTaskHandle);
    }
}

// restart the device every 1 hour to prevent memory leaks (only if pump is down):
[[noreturn]] void restartDeviceTask(void *pvParameters) {
    // if the device was restarted by the watchdog, it means that the watchdog
    // is working properly, so we should not restart the device manually:
    // In the future, delete this task or replace condition with `true` statement
    while (!wasRestartedByWatchdog || true) {
        vTaskDelay(3600 * 1000 / portTICK_PERIOD_MS);
        // Disabled the restart for testing reasons:
        //ESP.restart();
    }
}

// Removed synchronous WebServer loop; AsyncWebServer does not require handleClient()

[[noreturn]] void lcdCleanupTask(void *pvParameters) {
    while (true) {
        // Wait for 5 minutes (300 seconds)
        vTaskDelay(300 * 1000 / portTICK_PERIOD_MS);
        
        // Perform LCD cleanup and reprint
        lcdPrint(true);
        
        // esp_task_wdt_reset(); // Removed - task not registered with watchdog
    }
}

void setup() {
    Serial.begin(115200);

    wifiMutex = xSemaphoreCreateMutex();

    pinMode(RELAY_PIN, OUTPUT);
    setRelayState(false); // Disable by default

    setupSensors();

    lcd.init();
    lcd.setCursor(0, 0);
    lcd.print("Piec:   ....C  O");
    lcd.setCursor(0, 1);
    lcd.print("Boiler: ....C  N");

    const esp_reset_reason_t restartReason = esp_reset_reason();
    wasRestartedByWatchdog = restartReason == ESP_RST_TASK_WDT || restartReason == ESP_RST_WDT;
    debug_init();
    debug_install_log_hook();

    // Arduino framework already initializes watchdog, so we need to deinitialize first
    Serial.println("Deinitializing Arduino watchdog...");
    esp_task_wdt_deinit();
    
    // Now initialize with legacy API available in current core
    const int timeoutSeconds = 10; // 10 seconds
    const bool panicOnTimeout = true;
    Serial.println("Initializing watchdog (legacy API)...");
    esp_err_t wdt_result = esp_task_wdt_init(timeoutSeconds, panicOnTimeout);
    if (wdt_result != ESP_OK) {
        Serial.printf("Watchdog init failed: %s\n", esp_err_to_name(wdt_result));
    } else {
        Serial.println("Watchdog initialized successfully");
    }
    
    // Add the main loop task to watchdog
    esp_task_wdt_add(nullptr);
    Serial.println("Main loop task added to watchdog");

    // CORE 0:
    BaseType_t buttonResult = xTaskCreatePinnedToCore(buttonPressTask, "monitorButtonPress", 4096, nullptr, 0, &buttonTaskHandle, 0);
    Serial.printf("Button task creation: %s\n", buttonResult == pdPASS ? "SUCCESS" : "FAILED");
    
    xTaskCreatePinnedToCore(restartDeviceTask, "restartDevice", 4096, nullptr, 1, nullptr, 0);

    Serial.println("Starting WiFi setup...");
    esp_task_wdt_reset(); // Reset watchdog before WiFi setup
    
    if (xSemaphoreTake(wifiMutex, pdMS_TO_TICKS(5000))) {
        Serial.println("WiFi mutex acquired, connecting...");
        esp_task_wdt_reset(); // Reset watchdog during WiFi setup
        connectToBestNetwork();
        esp_task_wdt_reset(); // Reset watchdog after connection attempt
        otaSetup();
        esp_task_wdt_reset(); // Reset watchdog after OTA setup
        xSemaphoreGive(wifiMutex);
    } else {
        WebSerial.println("Failed to acquire WiFi mutex!");
    }
    
    Serial.println("WiFi setup completed, creating tasks...");
    WebSerial.println("WiFi setup completed, creating tasks...");
    esp_task_wdt_reset(); // Reset watchdog before task creation

    // CORE 1:
    esp_task_wdt_reset(); // Reset watchdog before creating temperature task
    BaseType_t tempResult = xTaskCreatePinnedToCore(scanTemperatureTask, "monitorTemperature", 4096, nullptr, 5, &temperatureTaskHandle, 1);
    WebSerial.printf("Temperature task creation: %s\n", tempResult == pdPASS ? "SUCCESS" : "FAILED");
    vTaskDelay(100 / portTICK_PERIOD_MS);
    esp_task_wdt_reset(); // Reset watchdog after temperature task
    
    esp_task_wdt_reset(); // Reset watchdog before creating WiFi connect task
    BaseType_t wifiConnectResult = xTaskCreatePinnedToCore(connectToNetworkIfDisconnectedTask, "connectToNetworkIfDisconnected", 2048, nullptr, 4, &wifiConnectTaskHandle, 1);
    WebSerial.printf("WiFi connect task creation: %s\n", wifiConnectResult == pdPASS ? "SUCCESS" : "FAILED");
    vTaskDelay(100 / portTICK_PERIOD_MS);
    esp_task_wdt_reset(); // Reset watchdog after WiFi connect task
    
    esp_task_wdt_reset(); // Reset watchdog before creating LCD tasks
    xTaskCreatePinnedToCore(lcdPrintTask, "lcdPrint", 3072, nullptr, 3, nullptr, 1);
    // No webServerTask needed for AsyncWebServer
    esp_task_wdt_reset(); // Reset watchdog after LCD tasks
    
    esp_task_wdt_reset(); // Reset watchdog before creating WiFi task
    BaseType_t wifiResult = xTaskCreatePinnedToCore(sendInfoThroughWifiTask, "sendInfoThroughWifi", 8192, nullptr, 1, &wifiTaskHandle, 1);
    WebSerial.printf("WiFi task creation: %s\n", wifiResult == pdPASS ? "SUCCESS" : "FAILED");
    vTaskDelay(100 / portTICK_PERIOD_MS);
    esp_task_wdt_reset(); // Reset watchdog after WiFi task
    
    esp_task_wdt_reset(); // Reset watchdog before creating cleanup task
    xTaskCreatePinnedToCore(lcdCleanupTask, "lcdCleanup", 2048, nullptr, 1, nullptr, 1);
    esp_task_wdt_reset(); // Reset watchdog after cleanup task
    
    // Small delay to ensure tasks are fully initialized
    vTaskDelay(100 / portTICK_PERIOD_MS);
    
    // Debug task handles
    WebSerial.printf("Task handles - Button: %p, Temp: %p, WiFi: %p, WiFiConnect: %p\n", 
                  buttonTaskHandle, temperatureTaskHandle, wifiTaskHandle, wifiConnectTaskHandle);
    
    // Register critical tasks with watchdog
    if (temperatureTaskHandle != nullptr) {
        esp_err_t result = esp_task_wdt_add(temperatureTaskHandle);
        WebSerial.printf("Temperature task registered with watchdog: %s\n", 
                      result == ESP_OK ? "SUCCESS" : esp_err_to_name(result));
    } else {
        WebSerial.println("Temperature task handle is NULL!");
    }
    
    if (buttonTaskHandle != nullptr) {
        esp_err_t result = esp_task_wdt_add(buttonTaskHandle);
        WebSerial.printf("Button task registered with watchdog: %s\n", 
                      result == ESP_OK ? "SUCCESS" : esp_err_to_name(result));
    } else {
        WebSerial.println("Button task handle is NULL!");
    }
    
    if (wifiTaskHandle != nullptr) {
        esp_err_t result = esp_task_wdt_add(wifiTaskHandle);
        WebSerial.printf("WiFi task registered with watchdog: %s\n", 
                      result == ESP_OK ? "SUCCESS" : esp_err_to_name(result));
    } else {
        WebSerial.println("WiFi task handle is NULL!");
    }
    
    if (wifiConnectTaskHandle != nullptr) {
        esp_err_t result = esp_task_wdt_add(wifiConnectTaskHandle);
        WebSerial.printf("WiFi connect task registered with watchdog: %s\n", 
                      result == ESP_OK ? "SUCCESS" : esp_err_to_name(result));
    } else {
        WebSerial.println("WiFi connect task handle is NULL!");
    }
    
    // Reset watchdog after setup is complete
    esp_task_wdt_reset();
}

void loop() {
    // Reset watchdog for main task
    esp_task_wdt_reset();
    vTaskDelay(1000 / portTICK_PERIOD_MS);
}
