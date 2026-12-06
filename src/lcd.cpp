#include "lcd.hpp"

#include <Arduino.h>
#include <LiquidCrystal_I2C.h>

#include "config.hpp"
#include "diagnostics.hpp"
#include "state.hpp"
#include "watchdog.hpp"

namespace {

LiquidCrystal_I2C lcd(config::LCD_I2C_ADDRESS, 16, 2);

constexpr uint32_t POLL_INTERVAL_MS = 100;
constexpr uint32_t REFRESH_INTERVAL_MS = 1000;

struct Shown {
    float furnaceC;
    float boilerC;
    bool relayOn;
    bool valid;
};
Shown shown = {};

bool backlightOn = false;
uint32_t backlightOnSinceMs = 0;

void drawStaticLabels() {
    // Column 15 spells "ON" / "OF" across both rows.
    lcd.setCursor(0, 0);
    lcd.print("Piec:   ....C  O");
    lcd.setCursor(0, 1);
    lcd.print("Boiler: ....C  N");
}

// Always exactly 4 characters, so it never overwrites the "C" after it.
void formatTemperature(char (&out)[8], float c) {
    if (c > -9.95f && c < 99.95f) {
        snprintf(out, sizeof(out), "%4.1f", c); // " 5.3", "45.3"
    } else {
        snprintf(out, sizeof(out), "%4.0f", c); // " 100", "-127"
    }
    out[4] = '\0';
}

void refresh(bool reinit) {
    if (reinit) {
        // Re-sending the init sequence recovers the HD44780 if EMI from the relay garbled it.
        lcd.init();
        lcd.setBacklight(backlightOn);
        drawStaticLabels();
        shown.valid = false;
    }

    if (!hasValidReading) return; // keep the "...." placeholders until the first reading

    const float furnaceC = furnaceTemperatureC;
    const float boilerC = boilerTemperatureC;
    const bool relayOn = isRelayOn;

    if (shown.valid && shown.furnaceC == furnaceC && shown.boilerC == boilerC && shown.relayOn == relayOn) {
        return;
    }

    char text[8];
    formatTemperature(text, furnaceC);
    lcd.setCursor(8, 0);
    lcd.print(text);

    formatTemperature(text, boilerC);
    lcd.setCursor(8, 1);
    lcd.print(text);

    lcd.setCursor(15, 1);
    lcd.print(relayOn ? 'N' : 'F');

    shown = {furnaceC, boilerC, relayOn, true};
}

void setBacklight(bool on) {
    backlightOn = on;
    if (on) backlightOnSinceMs = millis();
    lcd.setBacklight(on);
}

void pollTouch() {
    // Require two consecutive touched samples to filter out noise, and toggle only on a new press
    // (holding a finger on the pad no longer makes the backlight flicker).
    static uint8_t touchedSamples = 0;
    static bool pressHandled = false;

    const bool touched = touchRead(config::TOUCH_PIN) < config::TOUCH_THRESHOLD;
    touchedSamples = touched ? min<uint8_t>(touchedSamples + 1, 2) : 0;

    if (touchedSamples >= 2 && !pressHandled) {
        pressHandled = true;
        setBacklight(!backlightOn);
    } else if (touchedSamples == 0) {
        pressHandled = false;
    }

    if (backlightOn && millis() - backlightOnSinceMs > config::BACKLIGHT_TIMEOUT_MS) {
        setBacklight(false);
    }
}

} // namespace

void lcdSetup() {
    lcd.init();
    lcd.setBacklight(false);
    drawStaticLabels();
}

void displayTask(void *) {
    watchdogSubscribeCurrentTask();

    uint32_t lastRefreshMs = 0;
    uint32_t lastReinitMs = millis();

    for (;;) {
        pollTouch();

        const uint32_t now = millis();
        if (now - lastRefreshMs >= REFRESH_INTERVAL_MS) {
            lastRefreshMs = now;
            const bool reinit = now - lastReinitMs >= config::LCD_REINIT_INTERVAL_MS;
            if (reinit) lastReinitMs = now;
            refresh(reinit);
            diagnosticsHeartbeat(TaskId::Display);
        }

        watchdogFeed();
        vTaskDelay(pdMS_TO_TICKS(POLL_INTERVAL_MS));
    }
}
