#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <ArduinoJson.h>
#include "esp_task_wdt.h"
#include <WebSerialLite.h>

#include "state.hpp"
#include "wifi.hpp"

// Global variable for local IP address, default to "unknown"
String localIPAddress = "unknown";

int getNetworkRSSI(const char* ssid) {
    // Add timeout and error handling for WiFi scan
    const int n = WiFi.scanNetworks();
    if (n == WIFI_SCAN_FAILED) {
        WebSerial.println("WiFi scan failed");
        return -100;
    }
    // Long scans can starve the watchdog; reset once after scan completes
    esp_task_wdt_reset();
    for (int i = 0; i < n; i++) {
        if (WiFi.SSID(i) == ssid) {
            return WiFi.RSSI(i);
        }
    }
    return -100;
}

// Function to connect to the best network based on RSSI
void connectToBestNetwork() {
    const int rssi1 = getNetworkRSSI(SSID1);
    const int rssi2 = getNetworkRSSI(SSID2);

    WebSerial.print("RSSI for Network1: ");
    WebSerial.println(rssi1);
    WebSerial.print("RSSI for Network2: ");
    WebSerial.println(rssi2);

    // Connect to the network with the stronger signal
    if (rssi1 > rssi2 && rssi1 > -80) {
        WebSerial.println("Connecting to Network1...");
        WiFi.begin(SSID1, PASSWORD1);
    }
    else if (rssi2 > rssi1 && rssi2 > -80) {
        WebSerial.println("Connecting to Network2...");
        WiFi.begin(SSID2, PASSWORD2);
    }
    else {
        // Wi-Fi isn't that important, so we can afford to wait for a better signal
        WebSerial.println("Neither network is strong enough, aborting...");
        return;
    }

    const unsigned long int connectionStartMillis = millis();

    while (WiFi.status() != WL_CONNECTED && millis() - connectionStartMillis < CONNECTION_TIMEOUT) {
        // Use cooperative delay and feed watchdog while waiting
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
        WebSerial.println("Connecting to Wi-Fi...");
    }

    if (WiFi.status() == WL_CONNECTED) {
        localIPAddress = WiFi.localIP().toString();
        WebSerial.println("Connected to Wi-Fi!");
        WebSerial.print("Local IP: ");
        WebSerial.println(localIPAddress);
    } else {
        WebSerial.println("Failed to connect to Wi-Fi!");
        // Clear any WiFi errors
        WiFi.disconnect(true);
        // Yield and feed watchdog after disconnect
        vTaskDelay(1000 / portTICK_PERIOD_MS);
        esp_task_wdt_reset();
    }
}

float lastWifiInfoFurnaceTemp = -1;
float lastWifiInfoBoilerTemp = -1;

void sendInfoThroughWifi() {
    if (furnaceTemperatureC == lastWifiInfoFurnaceTemp && boilerTemperatureC == lastWifiInfoBoilerTemp) {
        return;
    }
    lastWifiInfoFurnaceTemp = furnaceTemperatureC;
    lastWifiInfoBoilerTemp = boilerTemperatureC;

    HTTPClient http;
    JsonDocument postDataJson;

    postDataJson["furnaceTemperature"] = furnaceTemperatureC;
    postDataJson["boilerTemperature"] = boilerTemperatureC;
    postDataJson["isPumpOn"] = isRelayOn;
    postDataJson["deviceVersion"] = DEVICE_VERSION;
    postDataJson["wasRestartedByWatchdog"] = wasRestartedByWatchdog;
    postDataJson["localIP"] = localIPAddress;

    String postData;
    serializeJson(postDataJson, postData);

    http.begin(SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(10000); // 10 second timeout
    http.setConnectTimeout(5000); // 5 second connection timeout

    const int httpResponseCode = http.POST(postData);

    if (httpResponseCode > 0) {
        WebSerial.printf("HTTP Response code: %d\n", httpResponseCode);
    }
    else {
        WebSerial.printf("HTTP POST failed, error: %s\n", HTTPClient::errorToString(httpResponseCode).c_str());
    }

    http.end();
}
