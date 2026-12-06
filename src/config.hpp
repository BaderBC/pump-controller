#pragma once

#include <Arduino.h>

#if __has_include("secrets.hpp")
#include "secrets.hpp"
#else
#error "Missing src/secrets.hpp - copy src/secrets.example.hpp to src/secrets.hpp and fill in your credentials."
#endif

// All tunables in one place. Times are in milliseconds unless the name says otherwise.
namespace config {

constexpr const char *DEVICE_VERSION = "1.1.0";
constexpr const char *SERVER_URL = "https://boiler.bstrama.com/api";

// --- Pins ---
constexpr uint8_t RELAY_PIN = 5; // active LOW
constexpr uint8_t FURNACE_SENSOR_PIN = 18;
constexpr uint8_t BOILER_SENSOR_PIN = 19;
constexpr uint8_t TOUCH_PIN = T0; // GPIO4
// LCD uses the default I2C pins: SDA 21, SCL 22
constexpr uint8_t LCD_I2C_ADDRESS = 0x27;

// --- Pump control ---
constexpr float MIN_FURNACE_TEMP_C = 25.0f;
constexpr float MAX_FURNACE_TEMP_C = 90.0f;
constexpr float HYSTERESIS_ON_C = 1.0f;   // pump on when furnace - boiler >= this
constexpr float HYSTERESIS_OFF_C = -0.5f; // pump off when furnace - boiler <= this
constexpr uint32_t DS18B20_CONVERSION_MS = 800; // 12-bit conversion takes up to 750 ms

// --- Display ---
constexpr int TOUCH_THRESHOLD = 45;
constexpr uint32_t BACKLIGHT_TIMEOUT_MS = 60 * 1000;
constexpr uint32_t LCD_REINIT_INTERVAL_MS = 5 * 60 * 1000; // recovers the LCD from EMI garbage

// --- Network ---
constexpr uint32_t WIFI_CONNECT_TIMEOUT_MS = 15 * 1000;
constexpr uint32_t WIFI_RETRY_INTERVAL_MS = 30 * 1000;
constexpr uint32_t REPORT_MIN_INTERVAL_MS = 5 * 1000;  // never report more often than this
constexpr uint32_t REPORT_HEARTBEAT_MS = 60 * 1000;    // report at least this often, even if nothing changed
constexpr int32_t HTTP_CONNECT_TIMEOUT_MS = 5 * 1000;
constexpr uint16_t HTTP_TIMEOUT_MS = 5 * 1000;
constexpr uint32_t TLS_HANDSHAKE_TIMEOUT_S = 5;        // library default is 120 s
constexpr uint8_t FAILURES_BEFORE_WIFI_RECONNECT = 3;
// Wi-Fi says "connected" but nothing gets through for this long -> restart.
constexpr uint32_t NETWORK_DEAD_RESTART_MS = 15 * 60 * 1000;
// Could not (re)connect to Wi-Fi at all for this long -> restart, in case the Wi-Fi driver is wedged.
constexpr uint32_t WIFI_DOWN_RESTART_MS = 60 * 60 * 1000;

// --- Watchdogs ---
// Worst-case blocking network call: DNS (~15 s) + connect + TLS + response, so keep this generous.
constexpr uint32_t TASK_WDT_TIMEOUT_S = 60;
// Hardware RTC watchdog - resets the whole chip if the supervisor stops feeding it.
constexpr uint32_t RTC_WDT_TIMEOUT_MS = 60 * 1000;
// Supervisor stops feeding the RTC watchdog when the temperature task is silent this long.
constexpr uint32_t TEMPERATURE_STALE_MS = 30 * 1000;

} // namespace config
