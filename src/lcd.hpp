#pragma once

// The display task is the only code that talks to the LCD (I2C), so no locking is needed.
// It also handles the touch button (backlight on/off).

void lcdSetup();
void displayTask(void *);
