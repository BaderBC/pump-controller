#include "web.hpp"

#include <ArduinoJson.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <Update.h>
#include <WebSerialLite.h>
#include <WiFi.h>

#include "config.hpp"
#include "diagnostics.hpp"
#include "log.hpp"
#include "state.hpp"

namespace {

AsyncWebServer webServer(80);

constexpr char UPLOAD_PAGE[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html>
<head>
    <title>ESP32 OTA Update</title>
</head>
<body>
    <h2>ESP32 Firmware Update</h2>
    <form method="POST" action="/update" enctype="multipart/form-data">
        <input type="file" name="firmware" accept=".bin">
        <input type="submit" value="Upload">
    </form>
</body>
</html>
)rawliteral";

#if defined(WEB_USERNAME) && defined(WEB_PASSWORD)
constexpr const char *USERNAME = WEB_USERNAME;
constexpr const char *PASSWORD = WEB_PASSWORD;
bool isAuthorized(AsyncWebServerRequest *request) {
    return request->authenticate(USERNAME, PASSWORD);
}
#else
constexpr const char *USERNAME = "";
constexpr const char *PASSWORD = "";
bool isAuthorized(AsyncWebServerRequest *) {
    return true;
}
#endif

void handleRoot(AsyncWebServerRequest *request) {
    if (!isAuthorized(request)) return request->requestAuthentication();
    request->send(200, "text/html", UPLOAD_PAGE);
}

void handleUpdateRequest(AsyncWebServerRequest *request) {
    if (!isAuthorized(request)) return request->requestAuthentication();

    const bool ok = !Update.hasError() && Update.isFinished();
    AsyncWebServerResponse *response =
        request->beginResponse(ok ? 200 : 500, "text/plain", ok ? "Update successful. Rebooting..." : "Update failed");
    response->addHeader("Connection", "close");
    request->send(response);

    if (ok) {
        logf("Firmware update successful");
        // Don't block the async TCP task with delay()+restart; the supervisor restarts us
        // shortly, after this response has gone out.
        requestRestart("firmware update");
    }
}

void handleUpdateUpload(AsyncWebServerRequest *request, const String &filename, size_t index, uint8_t *data,
                        size_t len, bool final) {
    if (!isAuthorized(request)) return;

    if (index == 0) {
        logf("Firmware update started: %s", filename.c_str());
        if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
            logf("Update.begin failed: %s", Update.errorString());
        }
    }

    if (!Update.hasError() && Update.write(data, len) != len) {
        logf("Update.write failed: %s", Update.errorString());
    }

    if (final && !Update.end(true)) {
        logf("Update.end failed: %s", Update.errorString());
    }
}

void sendHealth() {
    JsonDocument doc;
    doc["status"] = "ok";
    doc["deviceVersion"] = config::DEVICE_VERSION;
    doc["uptimeMs"] = millis();

    JsonObject temps = doc["temperatures"].to<JsonObject>();
    temps["furnaceC"] = furnaceTemperatureC.load();
    temps["boilerC"] = boilerTemperatureC.load();
    temps["valid"] = hasValidReading.load();
    temps["sensorErrors"] = sensorErrorCount.load();
    doc["isPumpOn"] = isRelayOn.load();

    JsonObject wifi = doc["wifi"].to<JsonObject>();
    const bool connected = WiFi.status() == WL_CONNECTED;
    wifi["connected"] = connected;
    wifi["ip"] = localIPAddress;
    if (connected) {
        wifi["ssid"] = WiFi.SSID();
        wifi["rssi"] = WiFi.RSSI();
    }

    diagnosticsFillJson(doc);

    String out;
    serializeJson(doc, out);
    out += '\n';
    WebSerial.write(reinterpret_cast<const uint8_t *>(out.c_str()), out.length());
}

void onWebSerialMessage(uint8_t *data, size_t len) {
    String command(reinterpret_cast<const char *>(data), len);
    command.trim();

    if (command == "/health") {
        sendHealth();
    } else if (command == "/restart") {
        requestRestart("WebSerial command");
    } else {
        logf("Unknown command: %s (try /health or /restart)", command.c_str());
    }
}

} // namespace

void webSetup() {
    webServer.on("/", HTTP_GET, handleRoot);
    webServer.on("/update", HTTP_POST, handleUpdateRequest, handleUpdateUpload);

    WebSerial.begin(&webServer, "/webserial", USERNAME, PASSWORD);
    WebSerial.onMessage(onWebSerialMessage);

    webServer.begin();
    logf("Web server started");
}
