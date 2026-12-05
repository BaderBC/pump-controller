#include "diagnostics.hpp"

#include <Arduino.h>
#include <Preferences.h>
#include <atomic>

namespace {

constexpr size_t HISTORY_LENGTH = 10;

struct TaskStats {
    std::atomic<uint32_t> lastHeartbeatMs{0};
    std::atomic<uint32_t> stackFreeBytes{0};
};

TaskStats taskStats[(size_t)TaskId::Count];

esp_reset_reason_t bootResetReason = ESP_RST_UNKNOWN;
uint32_t bootCount = 0;
uint8_t resetHistory[HISTORY_LENGTH] = {}; // newest first, raw esp_reset_reason_t values
size_t resetHistoryLength = 0;

std::atomic<const char *> restartReason{nullptr};

const char *taskName(TaskId task) {
    switch (task) {
        case TaskId::Supervisor: return "supervisor";
        case TaskId::Temperature: return "temperature";
        case TaskId::Display: return "display";
        case TaskId::Network: return "network";
        default: return "unknown";
    }
}

} // namespace

void diagnosticsInit() {
    bootResetReason = esp_reset_reason();

    Preferences prefs;
    if (!prefs.begin("diag", false)) return;

    bootCount = prefs.getUInt("boots", 0) + 1;
    prefs.putUInt("boots", bootCount);

    uint8_t stored[HISTORY_LENGTH] = {};
    const size_t storedLength = prefs.getBytes("resets", stored, sizeof(stored));

    resetHistory[0] = (uint8_t)bootResetReason;
    resetHistoryLength = 1;
    for (size_t i = 0; i < storedLength && resetHistoryLength < HISTORY_LENGTH; ++i) {
        resetHistory[resetHistoryLength++] = stored[i];
    }
    prefs.putBytes("resets", resetHistory, resetHistoryLength);
    prefs.end();
}

void diagnosticsHeartbeat(TaskId task) {
    auto &stats = taskStats[(size_t)task];
    stats.lastHeartbeatMs = millis();
    // On ESP32 FreeRTOS the high-water mark is reported in bytes.
    stats.stackFreeBytes = uxTaskGetStackHighWaterMark(nullptr);
}

uint32_t diagnosticsMsSinceHeartbeat(TaskId task) {
    return millis() - taskStats[(size_t)task].lastHeartbeatMs;
}

esp_reset_reason_t diagnosticsResetReason() {
    return bootResetReason;
}

bool diagnosticsWasWatchdogReset() {
    return bootResetReason == ESP_RST_TASK_WDT || bootResetReason == ESP_RST_INT_WDT ||
           bootResetReason == ESP_RST_WDT;
}

uint32_t diagnosticsBootCount() {
    return bootCount;
}

const char *resetReasonName(esp_reset_reason_t reason) {
    switch (reason) {
        case ESP_RST_POWERON: return "power-on";
        case ESP_RST_EXT: return "external-pin";
        case ESP_RST_SW: return "software";
        case ESP_RST_PANIC: return "panic";
        case ESP_RST_INT_WDT: return "interrupt-wdt";
        case ESP_RST_TASK_WDT: return "task-wdt";
        case ESP_RST_WDT: return "other-wdt"; // includes the RTC watchdog
        case ESP_RST_DEEPSLEEP: return "deep-sleep";
        case ESP_RST_BROWNOUT: return "brownout";
        case ESP_RST_SDIO: return "sdio";
        default: return "unknown";
    }
}

void diagnosticsFillJson(JsonDocument &doc) {
    JsonObject diag = doc["diagnostics"].to<JsonObject>();
    diag["bootCount"] = bootCount;
    diag["resetReason"] = resetReasonName(bootResetReason);
    diag["freeHeap"] = esp_get_free_heap_size();
    diag["minFreeHeap"] = esp_get_minimum_free_heap_size();
    diag["largestFreeBlock"] = heap_caps_get_largest_free_block(MALLOC_CAP_8BIT);

    JsonArray history = diag["resetHistory"].to<JsonArray>(); // newest first
    for (size_t i = 0; i < resetHistoryLength; ++i) {
        history.add(resetReasonName((esp_reset_reason_t)resetHistory[i]));
    }

    JsonArray tasks = diag["tasks"].to<JsonArray>();
    for (size_t i = 0; i < (size_t)TaskId::Count; ++i) {
        JsonObject t = tasks.add<JsonObject>();
        t["name"] = taskName((TaskId)i);
        t["msSinceHeartbeat"] = diagnosticsMsSinceHeartbeat((TaskId)i);
        t["stackFreeBytes"] = taskStats[i].stackFreeBytes.load();
    }
}

void requestRestart(const char *reason) {
    const char *expected = nullptr;
    restartReason.compare_exchange_strong(expected, reason);
}

const char *pendingRestartReason() {
    return restartReason.load();
}
