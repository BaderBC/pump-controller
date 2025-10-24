#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <ArduinoJson.h>

#include "state.hpp"
#include "wifi.hpp"

// Global variable for local IP address, default to "unknown"
String localIPAddress = "unknown";

int getNetworkRSSI(const char* ssid) {
    const int n = WiFi.scanNetworks();
    for (int i = 0; i < n; i++) {
        if (WiFi.SSID(i) == ssid
        ) {
            return WiFi.RSSI(i);
        }
    }
    return -100;
}

// Function to connect to the best network based on RSSI
void connectToBestNetwork() {
    const int rssi1 = getNetworkRSSI(SSID1);
    const int rssi2 = getNetworkRSSI(SSID2);

    Serial.print("RSSI for Network1: ");
    Serial.println(rssi1);
    Serial.print("RSSI for Network2: ");
    Serial.println(rssi2);

    // Connect to the network with the stronger signal
    if (rssi1 > rssi2 && rssi1 > -80) {
        Serial.println("Connecting to Network1...");
        WiFi.begin(SSID1, PASSWORD1);
    }
    else if (rssi2 > rssi1 && rssi2 > -80) {
        Serial.println("Connecting to Network2...");
        WiFi.begin(SSID2, PASSWORD2);
    }
    else {
        // Wi-Fi isn't that important, so we can afford to wait for a better signal
        Serial.println("Neither network is strong enough, aborting...");
        return;
    }

    const unsigned long int connectionStartMillis = millis();

    while (WiFi.status() != WL_CONNECTED && millis() - connectionStartMillis < CONNECTION_TIMEOUT) {
        delay(1000);
        Serial.println("Connecting to Wi-Fi...");
    }

    if (WiFi.status() == WL_CONNECTED) {
        localIPAddress = WiFi.localIP().toString();
        Serial.println("Connected to Wi-Fi!");
        Serial.print("Local IP: ");
        Serial.println(localIPAddress);
    } else {
        Serial.println("Failed to connect to Wi-Fi!");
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

    const int httpResponseCode = http.POST(postData);

    if (httpResponseCode > 0) {
        Serial.printf("HTTP Response code: %d\n", httpResponseCode);
    }
    else {
        Serial.printf("HTTP POST failed, error: %s\n", HTTPClient::errorToString(httpResponseCode).c_str());
    }

    http.end();
}
