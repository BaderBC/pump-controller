#pragma once

void temperatureSetup();     // relay pin + sensors; leaves the pump off
void temperatureTask(void *); // reads both sensors ~once per second and drives the relay
void setRelayState(bool enableRelay);
