#include <DallasTemperature.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoOTA.h>
#include <HTTPClient.h>
#include <Arduino.h>
#include <OneWire.h>
#include <WiFi.h>

#define THERMOMETER_FURNACE_PIN 18
#define THERMOMETER_BOILER_PIN 19
#define RELAY_PIN 5

#define TOUCH_PIN T0
#define TOUCH_THRESHOLD 40

#define LCD_SDA_PIN 21
#define LCD_SCL_PIN 22

#define BACKLIGHT_TIMEOUT_MS 60000
#define MIN_TEMPERATURE 25
#define MAX_TEMPERATURE 90
#define TEMP_HYSTERESIS_ON 4
#define TEMP_HYSTERESIS_OFF (-2)

#define CONNECTION_TIMEOUT 15000
#define WIFI_INFO_INTERVAL 60000
#define SERVER_URL "https://boiler.bstrama.com/"

#define SSID1 "FiberPro.pl--K-2162_1"
#define PASSWORD1 "REDACTED"

#define SSID2 "Garbatel"
#define PASSWORD2 "REDACTED"


LiquidCrystal_I2C lcd(0x27, 16, 2);
OneWire oneWireFurnace(THERMOMETER_FURNACE_PIN);
OneWire oneWireBoiler(THERMOMETER_BOILER_PIN);

DallasTemperature furnaceSensors(&oneWireFurnace);
DallasTemperature boilerSensors(&oneWireBoiler);

unsigned long backLightStartMillis = 0;
bool isBacklightOn = false;
bool isRelayOn = false;

unsigned long lastWifiAttemptTime = millis();

void setRelayOn(bool state);

void lcdPrint(float furnaceTemperatureC, float boilerTemperatureC);

void sendInfoThroughWifi(float furnaceTemperatureC, float boilerTemperatureC, bool isPumpOn = false);

void connectToBestNetwork();

void setup() {
    Serial.begin(115200);

    pinMode(RELAY_PIN, OUTPUT);
    setRelayOn(false);

    furnaceSensors.begin();
    Serial.println("DS18B20 Temperature Sensors Initialized.");
    boilerSensors.begin();
    Serial.println("DS18B20 Temperature Sensors Initialized.");

    lcd.init();
    lcd.setCursor(0, 0);
    lcd.print("Piec:   ....C  O");
    lcd.setCursor(0, 1);
    lcd.print("Boiler: ....C  F");

    connectToBestNetwork();

    ArduinoOTA.setPort(3232);
    ArduinoOTA.begin();
}

void loop() {
    ArduinoOTA.handle();
    const int touchValue = touchRead(TOUCH_PIN);
    // if touch detected and backlight is off:
    if (touchValue < TOUCH_THRESHOLD && !isBacklightOn) {
        lcd.backlight();
        isBacklightOn = true;
        backLightStartMillis = millis();
    }
    // if touch detected and backlight is on:
    else if (touchValue < TOUCH_THRESHOLD && isBacklightOn) {
        lcd.noBacklight();
        isBacklightOn = false;
    }
    // if backlight is on for more than 15 seconds, turn it off:
    else if (isBacklightOn && millis() - backLightStartMillis > BACKLIGHT_TIMEOUT_MS) {
        lcd.noBacklight();
        isBacklightOn = false;
    }

    furnaceSensors.requestTemperatures();
    boilerSensors.requestTemperatures();
    const float furnaceTemperatureC = furnaceSensors.getTempCByIndex(0);
    const float boilerTemperatureC = boilerSensors.getTempCByIndex(0);

    if (furnaceTemperatureC == DEVICE_DISCONNECTED_C || boilerTemperatureC == DEVICE_DISCONNECTED_C) {
        Serial.println("Error: Could not read temperature from sensors.");
        return;
    }

    lcdPrint(furnaceTemperatureC, boilerTemperatureC);

    if (millis() - lastWifiAttemptTime > WIFI_INFO_INTERVAL) {
        sendInfoThroughWifi(furnaceTemperatureC, boilerTemperatureC, isRelayOn);
        lastWifiAttemptTime = millis();
    }

    // if the temperature is out of range, turn off the relay:
    if (furnaceTemperatureC <= MIN_TEMPERATURE || furnaceTemperatureC >= MAX_TEMPERATURE) {
        setRelayOn(false);
        return;
    }

    // if the temperature is within the hysteresis range, don't change the relay state:
    float temperatureDifference = furnaceTemperatureC - boilerTemperatureC;
    if (temperatureDifference >= TEMP_HYSTERESIS_ON) {
        setRelayOn(true);
    }
    else if (temperatureDifference <= TEMP_HYSTERESIS_OFF) {
        setRelayOn(false);
    }

    lcdPrint(furnaceTemperatureC, boilerTemperatureC);
}

float oldFurnaceTemperatureC = -1;
float oldBoilerTemperatureC = -1;
bool oldRelayState = false;

void lcdPrint(const float furnaceTemperatureC, const float boilerTemperatureC) {
    // if nothing has changed, don't update the display:
    if (furnaceTemperatureC == oldFurnaceTemperatureC && boilerTemperatureC == oldBoilerTemperatureC && oldRelayState ==
        isRelayOn) {
        return;
    }
    oldFurnaceTemperatureC = furnaceTemperatureC;
    oldBoilerTemperatureC = boilerTemperatureC;
    oldRelayState = isRelayOn;

    // update furnace temperature:
    lcd.setCursor(8, 0);
    char furnaceTemperatureCString[3];
    dtostrf(furnaceTemperatureC, 4, 1, furnaceTemperatureCString);
    lcd.print(furnaceTemperatureCString);
    // update boiler temperature:
    lcd.setCursor(8, 1);
    char boilerTemperatureCString[4];
    dtostrf(boilerTemperatureC, 4, 1, boilerTemperatureCString);
    lcd.print(boilerTemperatureCString);

    // update relay state:
    lcd.setCursor(15, 1);
    if (isRelayOn) {
        lcd.print("N");
    }
    else {
        lcd.print("F");
    }
}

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

    Serial.println("Connected to Wi-Fi!");
}

float lastWifiInfoFurnaceTemp = -1;
float lastWifiInfoBoilerTemp = -1;

void sendInfoThroughWifi(const float furnaceTemperatureC, const float boilerTemperatureC, const bool isPumpOn) {
    if (furnaceTemperatureC == lastWifiInfoFurnaceTemp && boilerTemperatureC == lastWifiInfoBoilerTemp) {
        return;
    }
    lastWifiInfoFurnaceTemp = furnaceTemperatureC;
    lastWifiInfoBoilerTemp = boilerTemperatureC;

    HTTPClient http;
    String postData = "{\"furnaceTemperature\":" + String(furnaceTemperatureC, 1) +
                      ",\"boilerTemperature\":" + String(boilerTemperatureC, 1) +
                      ",\"isPumpOn\":" + String(isPumpOn) + "}";

    http.begin(SERVER_URL);
    http.addHeader("Content-Type", "application/json");

    int httpResponseCode = http.POST(postData);

    if (httpResponseCode > 0) {
        Serial.printf("HTTP Response code: %d\n", httpResponseCode);
    }
    else {
        Serial.printf("HTTP POST failed, error: %s\n", http.errorToString(httpResponseCode).c_str());
    }

    http.end();
}

void setRelayOn(const bool state) {
    isRelayOn = state;
    if (state) {
        digitalWrite(RELAY_PIN, LOW);
    }
    else {
        digitalWrite(RELAY_PIN, HIGH);
    }
}
