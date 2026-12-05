#include "state.hpp"

std::atomic<float> furnaceTemperatureC{0.0f};
std::atomic<float> boilerTemperatureC{0.0f};
std::atomic<bool> isRelayOn{false};
std::atomic<bool> hasValidReading{false};
std::atomic<uint32_t> sensorErrorCount{0};

char localIPAddress[16] = "unknown";
