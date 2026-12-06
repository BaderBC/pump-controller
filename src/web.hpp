#pragma once

// HTTP server on port 80: firmware upload page ("/", "/update") and WebSerial ("/webserial").
// Send "/health" in WebSerial for a JSON status dump.
void webSetup();
