#pragma once

#include <Arduino.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <ArduinoJson.h>

enum class DebugTaskId : uint8_t {
    MainLoop = 0,
    Temperature,
    Button,
    WifiSend,
    WifiConnect,
    LcdPrint,
    LcdCleanup,
    Count
};

void debug_init();
void debug_heartbeat(DebugTaskId taskId, TaskHandle_t taskHandle);
void debug_wifi_update();
const char* debug_task_name(DebugTaskId taskId);
void debug_fill_json(ArduinoJson::JsonDocument& doc);
void debug_install_log_hook();


