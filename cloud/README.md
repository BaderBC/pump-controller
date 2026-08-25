# Kotłownia — API + panel

Cloudflare Worker (Hono + a Durable Object) that receives readings from the ESP32
pump controller, keeps their history, and serves the React panel that shows them.

Everything is one deployable unit: `wrangler deploy` uploads the Worker, the
Durable Object and the built web app together.

```
src/worker/index.ts    HTTP routes (Hono)
src/worker/monitor.ts  PumpMonitor Durable Object — SQLite storage, live sockets, upkeep
src/shared/types.ts    the contract shared by both sides
src/web/               React + Vite + Tailwind panel
scripts/simulate.mjs   fills a local dev server with plausible history
```

## The device contract is fixed

The firmware in the boiler room POSTs to `SERVER_URL` (`src/wifi.hpp`), currently
`https://boiler.bstrama.com/api`, every 5 s — but only when a temperature actually
changed:

```json
{
  "furnaceTemperature": 62.4,
  "boilerTemperature": 48.1,
  "isPumpOn": true,
  "deviceVersion": "1.0.7",
  "wasRestartedByWatchdog": false,
  "localIP": "192.168.1.42"
}
```

`POST /api` accepts exactly that, unauthenticated, and answers `ok`. **Do not
change that route** unless the firmware is reflashed first.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api` | Device ingest (the path the firmware already uses) |
| POST | `/api/ingest` | Same handler, clearer name for anything written later |
| GET | `/api/state` | Live snapshot: temperatures, pump, health, today's stats, diagnostics |
| GET | `/api/history?range=1h\|6h\|24h\|7d\|30d` | Time series for the chart, always ≈720 points |
| GET | `/api/events?limit=50` | Pump starts/stops, reboots, outages |
| GET | `/api/export.csv?range=…` | 5-minute buckets as CSV |
| GET | `/api/live` | WebSocket: `state`, `sample`, `event`, `pong` messages |
| GET | `/api/health`, `/api/config` | Liveness and panel title |
| POST | `/api/reset` | Wipes history; requires `X-Device-Token`, so it is off unless a token is set |

## How the data is kept

One Durable Object (`idFromName("main")`) owns all state, so there is no race
between the device, the panel and the housekeeping alarm.

- **`samples`** — every accepted reading (min. 2 s apart), kept **72 h**.
- **`buckets`** — 5-minute aggregates: avg/min/max per sensor plus pump runtime,
  kept **400 days**. Pump runtime is accumulated from the interval that just
  ended, capped at 10 min, so irregular reporting does not inflate it.
- **`events`** — pump transitions, watchdog restarts, online/offline, last 4000.

`/api/history` groups whichever table fits the range into ~720 points, so a
30-day chart costs the same as a 1-hour one. A minute alarm notices a device that
went quiet, closes the open pump window, and prunes.

## Panel

Built phone-first — that is where it is actually read — and it widens into a
centred column on a desktop.

- One status card carries the whole answer: both temperatures with an hour-long
  sparkline, the pump state with how long it has held, the furnace-minus-boiler
  delta, and how fresh the reading is. On a 360 px phone that card, the range
  picker and the entire chart fit on the first screen without scrolling.
- Chart with 1 h → 30 d ranges, a pump-activity lane on the same time axis, a
  crosshair tooltip, a table view of the same numbers, and CSV export. Plot
  height, axis gutter and tick density all drop on a narrow screen.
- Today's four numbers as one grouped card; a collapsible diagnostics panel
  (firmware version, local IP, watchdog restarts, longest gap, stored rows,
  connected browsers).
- Native touches: 40 px hit targets, press feedback, no tap highlight or
  double-tap delay, safe-area insets, and `display: standalone` so adding it to
  a home screen opens it without browser chrome.
- Polish by default with an EN toggle, light/dark/auto, live over WebSocket with
  polling as the fallback.

## Development

```bash
pnpm install
pnpm build                       # build the web app into dist/client
pnpm dev                         # Worker + assets on http://127.0.0.1:8787
node scripts/simulate.mjs        # fill it with 30 days of plausible history
pnpm dev:web                     # optional: Vite HMR on :5173, proxying /api to :8787
pnpm typecheck
pnpm cf-typegen                  # regenerate worker-configuration.d.ts after editing wrangler.jsonc
```

`scripts/simulate.mjs` posts to `/api/seed`, which only exists when `ALLOW_SEED=1`
is set in `.dev.vars` — that file is gitignored and never deployed.

## Deploy

```bash
pnpm deploy                      # build + wrangler deploy
```

Then point the firmware's hostname at the Worker so nothing has to be reflashed:
in the Cloudflare dashboard add a custom domain (Workers & Pages → pump-controller
→ Settings → Domains & Routes) for `boiler.bstrama.com`. Until DNS moves, the
Worker also answers on its `*.workers.dev` URL.

Optional hardening, once the firmware can send a header:

```bash
wrangler secret put DEVICE_TOKEN   # ingest and reset then require X-Device-Token
```
