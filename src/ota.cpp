#include <WiFi.h>
#include <WebServer.h>
#include <Update.h>

WebServer webServer(80);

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

void handleRoot() {
    webServer.send(200, "text/html", uploadPage);
}

void handleUpdate() {
    HTTPUpload& upload = webServer.upload();

    if (upload.status == UPLOAD_FILE_START) {
        Serial.printf("Firmware update: %s\n", upload.filename.c_str());
        if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
            Update.printError(Serial);
        }
    } else if (upload.status == UPLOAD_FILE_WRITE) {
        if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
            Update.printError(Serial);
        }
    } else if (upload.status == UPLOAD_FILE_END) {
        if (Update.end(true)) {
            Serial.println("Update successful, rebooting...");
        } else {
            Update.printError(Serial);
        }
        webServer.send(200, "text/plain", "Update successful. Rebooting...");
        delay(500);
        ESP.restart();
    }
}

void otaSetup() {
    webServer.on("/", HTTP_GET, handleRoot);
    webServer.on("/update", HTTP_POST, []() {
        webServer.send(200, "text/plain", "Upload done");
    }, handleUpdate);

    webServer.begin();
    Serial.println("Web server started.");
}
