#pragma once

#if __has_include("secrets.hpp")
#include "secrets.hpp"
#else
#error "Missing src/secrets.hpp - copy src/secrets.example.hpp to src/secrets.hpp and fill in your Wi-Fi credentials."
#endif

#define SSID1 WIFI_SSID_1
#define PASSWORD1 WIFI_PASSWORD_1
#define CONNECTION_TIMEOUT 15000

#define SERVER_URL "https://boiler.bstrama.com/api"

#define SSID2 WIFI_SSID_2
#define PASSWORD2 WIFI_PASSWORD_2

#define DEVICE_VERSION "1.0.7"

// Global variable for local IP address
extern String localIPAddress;

void connectToBestNetwork();
void sendInfoThroughWifi();
