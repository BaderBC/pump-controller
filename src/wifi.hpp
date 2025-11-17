#pragma once

#define SSID1 "FiberPro.pl--K-2162_1"
#define PASSWORD1 "REDACTED"
#define CONNECTION_TIMEOUT 15000

#define SERVER_URL "https://boiler.bstrama.com/api"

#define SSID2 "Garbatel"
#define PASSWORD2 "REDACTED"

#define DEVICE_VERSION "1.0.7"

// Global variable for local IP address
extern String localIPAddress;

void connectToBestNetwork();
void sendInfoThroughWifi();
