#include <Arduino.h>
#include <LiquidCrystal_I2C.h>

#include "./state.hpp"
#include "./lcd.hpp"
#include <WebSerialLite.h>

bool isBacklightOn = false;
unsigned long backLightStartMillis = 0;

float oldFurnaceTemperatureC = -1;
float oldBoilerTemperatureC = -1;
bool oldRelayState = false;

LiquidCrystal_I2C lcd(0x27, 16, 2);

void lcdPrint(bool forceReprint) {
    // if nothing has changed and not forcing reprint, don't update the display:
    if (!forceReprint && furnaceTemperatureC == oldFurnaceTemperatureC && boilerTemperatureC == oldBoilerTemperatureC && oldRelayState ==
        isRelayOn) {
        return;
    }
    
    // If forcing reprint, perform LCD cleanup
    if (forceReprint) {
        lcd.clear();
        lcd.init();
        // Reprint static labels
        lcd.setCursor(0, 0);
        lcd.print("Piec:   ....C  O");
        lcd.setCursor(0, 1);
        lcd.print("Boiler: ....C  N");
        WebSerial.println("LCD cleanup and reprint completed");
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

bool isButtonPressed() {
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

    // if backlight is on for more than 60 seconds, turn it off:
    else if (isBacklightOn && millis() - backLightStartMillis > BACKLIGHT_TIMEOUT_MS) {
        lcd.noBacklight();
        isBacklightOn = false;
    }

    return touchValue < TOUCH_THRESHOLD;
}
