#include "network.hpp"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <climits>

#include "config.hpp"
#include "diagnostics.hpp"
#include "log.hpp"
#include "state.hpp"
#include "watchdog.hpp"

namespace {

struct KnownNetwork {
    const char *ssid;
    const char *password;
};

const KnownNetwork KNOWN_NETWORKS[] = {
    {WIFI_SSID_1, WIFI_PASSWORD_1},
    {WIFI_SSID_2, WIFI_PASSWORD_2},
};

// Wi-Fi state
bool hasAttemptedConnect = false;
uint32_t lastConnectAttemptMs = 0;
uint32_t disconnectedSinceMs = 0;
bool wasConnected = false;

// Reporting state
bool hasAttemptedReport = false;
bool hasReported = false;
uint32_t lastReportMs = 0;
float lastReportedFurnaceC = 0;
float lastReportedBoilerC = 0;
bool lastReportedRelayOn = false;

// Failure tracking (only counted while Wi-Fi claims to be connected)
constexpr uint32_t MIN_FAILURES_BEFORE_RESTART = 10;
uint32_t consecutiveFailures = 0;
uint32_t firstFailureMs = 0;

bool connectToBestNetwork() {
    WiFi.disconnect();

    const int found = WiFi.scanNetworks();
    watchdogFeed();
    if (found < 0) {
        logf("Wi-Fi scan failed (%d)", found);
        return false;
    }

    const KnownNetwork *best = nullptr;
    int bestRssi = INT_MIN;
    for (int i = 0; i < found; ++i) {
        for (const auto &network : KNOWN_NETWORKS) {
            if (WiFi.SSID(i) == network.ssid && WiFi.RSSI(i) > bestRssi) {
                best = &network;
                bestRssi = WiFi.RSSI(i);
            }
        }
    }
    WiFi.scanDelete();

    if (!best) {
        logf("No known Wi-Fi network in range (%d networks seen)", found);
        return false;
    }

    logf("Connecting to %s (%d dBm)...", best->ssid, bestRssi);
    WiFi.begin(best->ssid, best->password);

    const uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < config::WIFI_CONNECT_TIMEOUT_MS) {
        vTaskDelay(pdMS_TO_TICKS(250));
        watchdogFeed();
    }

    if (WiFi.status() != WL_CONNECTED) {
        logf("Wi-Fi connection to %s timed out", best->ssid);
        WiFi.disconnect();
        return false;
    }
    return true;
}

void onConnected() {
    snprintf(localIPAddress, sizeof(localIPAddress), "%s", WiFi.localIP().toString().c_str());
    logf("Wi-Fi connected: %s, IP %s, %d dBm", WiFi.SSID().c_str(), localIPAddress, WiFi.RSSI());
}

void recordFailure() {
    if (consecutiveFailures++ == 0) firstFailureMs = millis();

    if (consecutiveFailures % config::FAILURES_BEFORE_WIFI_RECONNECT == 0) {
        logf("%lu reports failed in a row - forcing Wi-Fi reconnect", (unsigned long)consecutiveFailures);
        WiFi.disconnect();
    }
    // The count check stops a stale firstFailureMs (e.g. after a long Wi-Fi outage) from
    // restarting the device on the first failure after reconnecting.
    if (consecutiveFailures >= MIN_FAILURES_BEFORE_RESTART &&
        millis() - firstFailureMs > config::NETWORK_DEAD_RESTART_MS) {
        requestRestart("network unreachable while Wi-Fi reported connected");
    }
}

bool shouldReport(float furnaceC, float boilerC, bool relayOn) {
    if (!hasValidReading) return false;

    // lastReportMs is the last *attempt*, so failures are rate-limited too.
    const uint32_t sinceLast = millis() - lastReportMs;
    if (hasAttemptedReport && sinceLast < config::REPORT_MIN_INTERVAL_MS) return false;
    if (!hasReported) return true;
    if (sinceLast >= config::REPORT_HEARTBEAT_MS) return true;
    return furnaceC != lastReportedFurnaceC || boilerC != lastReportedBoilerC || relayOn != lastReportedRelayOn;
}

void reportStatus() {
    const float furnaceC = furnaceTemperatureC;
    const float boilerC = boilerTemperatureC;
    const bool relayOn = isRelayOn;

    if (!shouldReport(furnaceC, boilerC, relayOn)) return;
    hasAttemptedReport = true;
    lastReportMs = millis();

    JsonDocument doc;
    doc["furnaceTemperature"] = furnaceC;
    doc["boilerTemperature"] = boilerC;
    doc["isPumpOn"] = relayOn;
    doc["deviceVersion"] = config::DEVICE_VERSION;
    doc["wasRestartedByWatchdog"] = diagnosticsWasWatchdogReset();
    doc["resetReason"] = resetReasonName(diagnosticsResetReason());
    doc["bootCount"] = diagnosticsBootCount();
    doc["uptimeMs"] = millis();
    doc["freeHeap"] = esp_get_free_heap_size();
    doc["localIP"] = localIPAddress;

    String body;
    serializeJson(doc, body);

    WiFiClientSecure client;
    client.setInsecure(); // same as before: no certificate check
    client.setHandshakeTimeout(config::TLS_HANDSHAKE_TIMEOUT_S);

    HTTPClient http;
    http.setConnectTimeout(config::HTTP_CONNECT_TIMEOUT_MS);
    http.setTimeout(config::HTTP_TIMEOUT_MS);

    int code = HTTPC_ERROR_CONNECTION_REFUSED;
    if (http.begin(client, config::SERVER_URL)) {
        http.addHeader("Content-Type", "application/json");
        code = http.POST(body);
        http.end();
    }

    if (code <= 0) {
        logf("Report failed: %s", HTTPClient::errorToString(code).c_str());
        recordFailure();
        return;
    }

    // Any HTTP response means the network path works, even if the server complained.
    if (code >= 400) logf("Report rejected by server: HTTP %d", code);
    consecutiveFailures = 0;
    hasReported = true;
    lastReportedFurnaceC = furnaceC;
    lastReportedBoilerC = boilerC;
    lastReportedRelayOn = relayOn;
}

void maintainConnection() {
    const uint32_t now = millis();
    if (disconnectedSinceMs == 0) disconnectedSinceMs = now | 1;

    if (wasConnected) {
        wasConnected = false;
        snprintf(localIPAddress, sizeof(localIPAddress), "unknown");
        logf("Wi-Fi disconnected");
    }

    // The driver auto-reconnects to the same AP; we additionally rescan periodically,
    // which also lets us switch to the other network.
    if (!hasAttemptedConnect || now - lastConnectAttemptMs >= config::WIFI_RETRY_INTERVAL_MS) {
        hasAttemptedConnect = true;
        connectToBestNetwork();
        lastConnectAttemptMs = millis();
    }

    // Pump control never depends on Wi-Fi. This only guards against a wedged Wi-Fi driver.
    if (millis() - disconnectedSinceMs > config::WIFI_DOWN_RESTART_MS) {
        requestRestart("Wi-Fi down for too long");
    }
}

} // namespace

void networkSetup() {
    WiFi.persistent(false); // don't rewrite credentials to flash on every connect
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
}

void networkTask(void *) {
    watchdogSubscribeCurrentTask();

    for (;;) {
        if (WiFi.status() == WL_CONNECTED) {
            if (!wasConnected) {
                wasConnected = true;
                onConnected();
            }
            disconnectedSinceMs = 0;
            reportStatus();
        } else {
            maintainConnection();
        }

        diagnosticsHeartbeat(TaskId::Network);
        watchdogFeed();
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}
