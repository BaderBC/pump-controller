#include <WiFi.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <WebSerialLite.h>
#include <Update.h>
#include <ArduinoJson.h>
#include "state.hpp"
#include "wifi.hpp"
#include "debug.hpp"

AsyncWebServer webServer(80);

constexpr char uploadPage[] PROGMEM = R"rawliteral(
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

void handleRoot(AsyncWebServerRequest* request) {
    request->send(200, "text/html", uploadPage);
}

// Upload handling functions for AsyncWebServer
static void handleUpdateRequest(AsyncWebServerRequest* request) {
    const bool ok = !Update.hasError();
    AsyncWebServerResponse* response = request->beginResponse(200, "text/plain", ok ? "Update successful. Rebooting..." : "Update failed");
    response->addHeader("Connection", "close");
    request->send(response);
    if (ok) {
        WebSerial.println("Update successful, rebooting...");
        delay(500);
        ESP.restart();
    }
}

static void handleUpdateUpload(
    AsyncWebServerRequest* request,
    const String& filename,
    size_t index,
    uint8_t* data,
    size_t len,
    bool final
) {
    if (index == 0) {
        WebSerial.printf("Firmware update start: %s\n", filename.c_str());
        if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
            Update.printError(Serial);
        }
    }

    if (!Update.hasError()) {
        if (Update.write(data, len) != len) {
            Update.printError(Serial);
        }
    }

    if (final) {
        if (!Update.end(true)) {
            Update.printError(Serial);
        }
    }
}

void recvWebSerialMsg(uint8_t *data, size_t len){
    String d = "";
    d.reserve(len + 1);
    for(int i=0; i < (int)len; i++){
        d += char(data[i]);
    }
    d.trim();

    if (d == "/health") {
        JsonDocument doc;
        doc["status"] = "ok";
        doc["deviceVersion"] = DEVICE_VERSION;
        doc["uptimeMs"] = (uint32_t)millis();
        JsonObject temps = doc["temperatures"].to<JsonObject>();
        temps["furnaceC"] = furnaceTemperatureC;
        temps["boilerC"] = boilerTemperatureC;
        doc["isPumpOn"] = isRelayOn;
        doc["wasRestartedByWatchdog"] = wasRestartedByWatchdog;

        JsonObject wifi = doc["wifi"].to<JsonObject>();
        const bool connected = WiFi.status() == WL_CONNECTED;
        wifi["connected"] = connected;
        wifi["ip"] = localIPAddress;
        wifi["ssid"] = connected ? WiFi.SSID() : String("unknown");
        wifi["rssi"] = connected ? WiFi.RSSI() : -100;

        debug_fill_json(doc);

        String out;
        serializeJson(doc, out);
        WebSerial.println(out);
        return;
    }

    WebSerial.print("Unknown command: ");
    WebSerial.println(d);
}

void otaSetup() {
    webServer.on("/", HTTP_GET, handleRoot);
    webServer.on("/update", HTTP_POST, handleUpdateRequest, handleUpdateUpload);

    WebSerial.begin(&webServer);
    WebSerial.onMessage(recvWebSerialMsg);

    webServer.begin();
    WebSerial.println("Web server started.");
}
