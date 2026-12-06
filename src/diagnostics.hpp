#pragma once

#include <ArduinoJson.h>
#include <esp_system.h>

enum class TaskId : uint8_t {
    Supervisor = 0,
    Temperature,
    Display,
    Network,
    Count
};

// Records this boot's reset reason in flash (NVS), so the history survives a power cycle.
void diagnosticsInit();

// Call from inside the task itself - also records its stack high-water mark.
void diagnosticsHeartbeat(TaskId task);
uint32_t diagnosticsMsSinceHeartbeat(TaskId task);

esp_reset_reason_t diagnosticsResetReason();
bool diagnosticsWasWatchdogReset();
uint32_t diagnosticsBootCount();
const char *resetReasonName(esp_reset_reason_t reason);

void diagnosticsFillJson(JsonDocument &doc);

// Ask the supervisor to restart the device cleanly (safe to call from any task / callback).
void requestRestart(const char *reason);
const char *pendingRestartReason(); // nullptr when no restart is pending
