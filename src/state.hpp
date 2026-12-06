#pragma once

#include <atomic>
#include <cstdint>

// Values shared between tasks running on both cores.
extern std::atomic<float> furnaceTemperatureC;
extern std::atomic<float> boilerTemperatureC;
extern std::atomic<bool> isRelayOn;
extern std::atomic<bool> hasValidReading;
extern std::atomic<uint32_t> sensorErrorCount;

// IP as a fixed buffer (not a String) so reading it from another task can't touch freed heap.
extern char localIPAddress[16];
