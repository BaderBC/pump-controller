#include "log.hpp"

#include <Arduino.h>
#include <WebSerialLite.h>
#include <cstdarg>

namespace {

constexpr size_t LINE_LENGTH = 160;
constexpr size_t QUEUE_LENGTH = 24;

struct LogLine {
    char text[LINE_LENGTH];
};

QueueHandle_t logQueue = nullptr;

} // namespace

void logInit() {
    if (!logQueue) {
        logQueue = xQueueCreate(QUEUE_LENGTH, sizeof(LogLine));
    }
}

void logf(const char *fmt, ...) {
    LogLine line;
    const int prefix = snprintf(line.text, sizeof(line.text), "[%lu] ", (unsigned long)(millis() / 1000));

    va_list args;
    va_start(args, fmt);
    vsnprintf(line.text + prefix, sizeof(line.text) - prefix, fmt, args);
    va_end(args);

    if (!logQueue) {
        Serial.println(line.text);
        return;
    }
    // Never block the caller: if the queue is full the line is dropped.
    xQueueSend(logQueue, &line, 0);
}

void logFlush() {
    if (!logQueue) return;

    LogLine line;
    while (xQueueReceive(logQueue, &line, 0) == pdTRUE) {
        Serial.println(line.text);

        // One WebSocket message per line (println() would send two).
        const size_t len = strnlen(line.text, sizeof(line.text) - 1);
        line.text[len] = '\n';
        WebSerial.write(reinterpret_cast<const uint8_t *>(line.text), len + 1);
    }
}
