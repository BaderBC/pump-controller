# pump-controller

Heating-pump controller for a solid-fuel furnace: an ESP32 runs the pump on a
temperature difference, and a Cloudflare Worker collects what it reports and
shows it.

| Directory | What it is |
| --- | --- |
| `src/`, `platformio.ini` | ESP32 firmware (PlatformIO / Arduino). Reads two DS18B20 sensors, drives the relay with a ±1 °C / −0.5 °C hysteresis, drives the LCD, and POSTs its state to the server every 5 s. |
| `cloud/` | The API and the web panel — Cloudflare Workers (Hono + Durable Object) with a React/Vite/Tailwind front end. See [`cloud/README.md`](cloud/README.md). |

The firmware posts to `SERVER_URL` in `src/wifi.hpp`. The Worker serves that exact
route (`POST /api`) with the exact payload the firmware already sends, so the
device needs no changes when the server is redeployed.
