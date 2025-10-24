#pragma once

#include <LiquidCrystal_I2C.h>

#define TOUCH_PIN T0
#define TOUCH_THRESHOLD 45
#define BACKLIGHT_TIMEOUT_MS 60000

#define LCD_SDA_PIN 21
#define LCD_SCL_PIN 22

extern LiquidCrystal_I2C lcd;

void lcdPrint(bool forceReprint);
bool isButtonPressed();