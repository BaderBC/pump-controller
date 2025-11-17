#include "debug.hpp"
#include <WiFi.h>
#include <WebSerialLite.h>
#include <ArduinoJson.h>

// RTC retained snapshot persists across soft resets
RTC_DATA_ATTR static uint32_t boot_counter = 0;
RTC_DATA_ATTR static uint32_t last_reset_reason = 0;
RTC_DATA_ATTR static char last_wdt_log[192] = {0};

struct TaskSnapshot {
    uint32_t lastHeartbeatMs;
    uint32_t stackHighWaterWords;
};

RTC_DATA_ATTR static TaskSnapshot tasks[(int)DebugTaskId::Count] = {};

void debug_init() {
    boot_counter++;
    last_reset_reason = (uint32_t)esp_reset_reason();
}

static UBaseType_t getHighWater(TaskHandle_t handle) {
    if (!handle) return 0;
    return uxTaskGetStackHighWaterMark(handle);
}

void debug_heartbeat(DebugTaskId taskId, TaskHandle_t taskHandle) {
    const int idx = (int)taskId;
    if (idx < 0 || idx >= (int)DebugTaskId::Count) return;
    tasks[idx].lastHeartbeatMs = millis();
    tasks[idx].stackHighWaterWords = (uint32_t)getHighWater(taskHandle);
}

void debug_wifi_update() {
    // reserved for future
}

const char* debug_task_name(DebugTaskId taskId) {
    switch (taskId) {
        case DebugTaskId::MainLoop: return "mainLoop";
        case DebugTaskId::Temperature: return "temperature";
        case DebugTaskId::Button: return "button";
        case DebugTaskId::WifiSend: return "wifiSend";
        case DebugTaskId::WifiConnect: return "wifiConnect";
        case DebugTaskId::LcdPrint: return "lcdPrint";
        case DebugTaskId::LcdCleanup: return "lcdCleanup";
        default: return "unknown";
    }
}

void debug_fill_json(ArduinoJson::JsonDocument& doc) {
    JsonObject dbg = doc["debug"].to<JsonObject>();
    dbg["bootCount"] = boot_counter;
    dbg["resetReason"] = last_reset_reason;
    dbg["freeHeap"] = (uint32_t)esp_get_free_heap_size();
    dbg["minFreeHeap"] = (uint32_t)xPortGetMinimumEverFreeHeapSize();
    if (last_wdt_log[0] != '\0') {
        dbg["lastWdtLog"] = last_wdt_log;
    }

    JsonArray taskArr = dbg["tasks"].to<JsonArray>();
    for (int i = 0; i < (int)DebugTaskId::Count; ++i) {
        JsonObject t = taskArr.add<JsonObject>();
        t["name"] = debug_task_name((DebugTaskId)i);
        t["lastHeartbeatMs"] = tasks[i].lastHeartbeatMs;
        t["stackHighWaterWords"] = tasks[i].stackHighWaterWords;
    }
}

// Capture WDT lines printed by ESP-IDF into a retained buffer
static int vprintf_hook(const char* fmt, va_list args) {
    // Peek at the formatted line length
    char smallBuf[64];
    int len = vsnprintf(smallBuf, sizeof(smallBuf), fmt, args);
    // Forward to default printer first
    int written = vprintf(fmt, args);

    // Detect watchdog log patterns
    if (len > 0) {
        // Unfortunately we can't reuse the va_list; we mark when watchdog lines are printed via smallBuf
        // We match common fragments: "task_wdt:", "Task watchdog got triggered", "Tasks currently running"
        if (strstr(smallBuf, "task_wdt") || strstr(smallBuf, "Task watchdog") || strstr(smallBuf, "Tasks currently")) {
            // Store truncated copy for post-reboot analysis
            strncpy(last_wdt_log, smallBuf, sizeof(last_wdt_log) - 1);
            last_wdt_log[sizeof(last_wdt_log) - 1] = '\0';
        }
    }
    return written;
}

void debug_install_log_hook() {
    // Install a hook for low-level logging if supported
    // On Arduino-ESP32, esp_log_set_vprintf is available
    esp_log_set_vprintf(&vprintf_hook);
}


