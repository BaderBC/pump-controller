#pragma once

// Thread-safe logging. Any task may call logf(); lines are queued and written to
// Serial and WebSerial by a single task (the supervisor loop) via logFlush().
// This keeps WebSerial/AsyncWebSocket calls off the other tasks.

void logInit();
void logf(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
void logFlush();
