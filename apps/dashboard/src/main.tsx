import "./csp";
import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
import {
  LayoutDashboard,
  Cpu,
  ArrowUpFromLine,
  Settings2,
  Wifi,
  Sun,
  Moon,
  PanelLeft,
  ChevronRight,
  Flame,
  Droplet,
  ArrowLeftRight,
  ArrowUpRight,
  Power,
  Play,
  Square,
  RefreshCw,
  Clock3,
  Activity,
  UploadCloud,
  TerminalSquare,
  Box,
  Eye,
  LockKeyhole,
  TriangleAlert,
  X,
  RotateCcw,
  PowerOff,
} from "lucide-react";
import { type Command, type Sample, staleMs, hasGap } from "@boiler/protocol";
import { usePanel, type Panel } from "./usePanel";
import { PublicHistory } from "./PublicHistory";
import { PanelKeys } from "./PanelKeys";
import { Signal } from "./Signal";
import { Chart, Spark } from "./Chart";
import { names, clock, degrees, date, duration } from "./data";
import { Login, Logo, Settings, auth } from "./auth";
import "@fontsource-variable/geist";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";

const icons = [
  LayoutDashboard,
  Cpu,
  TerminalSquare,
  ArrowUpFromLine,
  Settings2,
];
const paths = ["overview", "device", "console", "firmware", "settings"];
function Rotor({ moving }: { moving: boolean }) {
  return (
    <svg
      className={"rotor " + (moving ? "moving" : "")}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <path
          key={i}
          transform={"rotate(" + i * 60 + " 32 32)"}
          d="M29 24C24 16 28 3 39 3c6 0 10 5 7 11-2 4-9 4-11 10a9 9 0 0 0-6 0"
          fill="currentColor"
        />
      ))}
      <circle cx="32" cy="32" r="5.6" fill="currentColor" />
    </svg>
  );
}
function Board() {
  return (
    <svg className="board" viewBox="0 0 180 106" aria-hidden>
      <defs>
        <linearGradient id="pcb" x1="0" x2="1" y2="1">
          <stop stopColor="#285554" />
          <stop offset="1" stopColor="#122929" />
        </linearGradient>
        <linearGradient id="metal" x1="0" x2="1" y2="1">
          <stop stopColor="#afb9bc" />
          <stop offset=".5" stopColor="#f4f4f0" />
          <stop offset="1" stopColor="#9da5a8" />
        </linearGradient>
      </defs>
      <g transform="translate(6 7)">
        <rect x="0" y="2" width="166" height="90" rx="8" fill="#162927" />
        <rect width="166" height="89" rx="8" fill="url(#pcb)" />
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={"translate(" + (15 + i * 12) + ",0)"}>
            <path
              d="M0 10v12l9 9v43"
              fill="none"
              stroke="#54817c"
              strokeWidth=".7"
            />
            {[6, 82].map((y) => (
              <circle
                key={y}
                cy={y}
                r={3.5}
                fill="#111e24"
                stroke="#c6a463"
                strokeWidth="1.5"
              />
            ))}
          </g>
        ))}
        <rect x="2" y="16" width="36" height="57" fill="#122427" />
        <path
          d="M28 66H9V56h18V46H9V36h18V26H8v-6"
          fill="none"
          stroke="#c3a87a"
          strokeWidth="2"
        />
        <rect x="34" y="15" rx="2" width="62" height="58" fill="url(#metal)" />
        <text x="44" y="39" fontSize="8.5" fontWeight="800" fill="#586066">
          ESP32-S3
        </text>
        <text x="44" y="50" fontSize="5.5" fill="#697074">
          WROOM-1
        </text>
        {Array.from({ length: 14 }, (_, i) => (
          <rect
            key={i}
            x={44 + i * 2.6}
            y={57}
            width={i % 3 ? 1.5 : 1}
            height="6"
            fill="#6a7377"
          />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i} transform={"translate(105 " + (19 + i * 11) + ")"}>
            <rect width="6" height="4" fill="#b9ada1" />
            <rect x="9" width="5" height="4" fill="#ceb896" />
            <rect x="27" width="11" height="4" fill="#b2b4ad" />
          </g>
        ))}
        <rect
          x="115"
          y="31"
          width="23"
          height="26"
          fill="#131b1c"
          stroke="#899593"
        />
        <rect x="148" y="30" width="23" height="29" rx="3" fill="url(#metal)" />
        <circle cx="146" cy="66" r="2.8" fill="#49ff9c" />
      </g>
    </svg>
  );
}
function Metrics({
  samples,
  last,
  live,
  guest,
  now,
}: {
  samples: Sample[];
  last: Sample | null;
  live: boolean;
  guest: boolean;
  now: number;
}) {
  const s = last?.state;
  const offlineSensors = live && s?.furnace === null && s.boiler === null;
  const read = (sample: Sample, index: number) => {
    const { furnace: f, boiler: b } = sample.state;
    return index === 0
      ? f
      : index === 1
        ? b
        : f != null && b != null
          ? f - b
          : null;
  };
  return (
    <div className="metrics">
      {[
        "Temperatura pieca",
        "Temperatura bojlera",
        "Różnica temperatur",
        "Pompa obiegowa",
      ].map((title, i) => {
        const Icon = [Flame, Droplet, ArrowLeftRight, Activity][i];
        const color = ["orange", "blue", "violet", "green"][i];
        const val = last && live ? read(last, i) : null;
        const spark = samples
          .slice(-80)
          .map((o) => read(o, i))
          .filter((n) => n != null);
        if (i === 2 && guest && offlineSensors)
          return (
            <section className="panel metric violet" key={title}>
              <div className="metric-name">
                <span className="metric-icon">
                  <Clock3 />
                </span>
                Ostatni odczyt
              </div>
              <div className="value word">{clock(last!.at, true)}</div>
              <div className="nosensor">
                {Math.max(0, Math.floor((now - last!.at) / 1000))} s temu
              </div>
            </section>
          );
        if (i === 2 && offlineSensors)
          return (
            <section className="panel metric violet" key={title}>
              <div className="metric-name">
                <span className="metric-icon">
                  <Cpu />
                </span>
                Sterownik
              </div>
              <div className="value word">ESP32-S3</div>
              <div className="nosensor">Firmware {last?.version}</div>
            </section>
          );
        return (
          <section className={"panel metric " + color} key={title}>
            <div className="metric-name">
              <span className="metric-icon">
                <Icon />
              </span>
              {title}
            </div>
            {i < 3 ? (
              <>
                <div className="value">
                  {degrees(val)}
                  {val != null && <small>°C</small>}
                </div>
                {val != null ? (
                  <Spark values={spark} color={color} />
                ) : (
                  <div className="nosensor">
                    {live
                      ? i < 2
                        ? "Brak odczytu" + (guest ? "" : " · J" + (7 + i))
                        : "Niepełny pomiar"
                      : "Brak danych"}
                  </div>
                )}
              </>
            ) : (
              <>
                <div
                  className={"value word " + (live && s?.pump ? "running" : "")}
                >
                  {live ? (s?.pump ? "Pracuje" : "Wyłączona") : "—"}
                </div>
                <div className="pumpline">
                  <span className={"led " + (live && s?.pump ? "on" : "")} />
                  Wyjście P1
                </div>
                <Rotor moving={!!s?.pump && live} />
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
function DeviceRows({ sample }: { sample: Sample | null }) {
  const s = sample;
  return (
    <div className="device-rows">
      {[
        [Wifi, "Sygnał Wi-Fi", s?.rssi ? s.rssi + " dBm" : "—"],
        [Clock3, "Czas pracy", s ? duration(s.uptime_s) : "—"],
        [Box, "Firmware", s ? "v" + s.version : "—"],
      ].map(([Ic, label, v]) => {
        const Icon = Ic as typeof Wifi;
        return (
          <div key={String(label)}>
            <Icon />
            <span>{String(label)}</span>
            <b>{String(v)}</b>
          </div>
        );
      })}
    </div>
  );
}
function Overview({
  p,
  hours,
  change,
  isDemo,
  now,
  go,
}: {
  p: Panel;
  hours: number;
  change: (n: number) => void;
  isDemo: boolean;
  now: number;
  go: (n: number) => void;
}) {
  const { samples, last } = p.data;
  const live = !!last && (isDemo || now - last.at < staleMs);
  const noProbes =
    !!last &&
    !isDemo &&
    !samples.some((s) => s.state.furnace != null || s.state.boiler != null);
  const events = samples
    .filter(
      (s, i) =>
        i > 0 &&
        (isDemo || !hasGap(samples[i - 1], s)) &&
        s.state.pump !== samples[i - 1].state.pump,
    )
    .reverse()
    .slice(0, 3);
  return (
    <>
      {!isDemo && !live && (
        <div className="notice">
          <TriangleAlert />
          {last
            ? "Raport jest nieaktualny. Stan wyjścia P1 jest nieznany."
            : "Czekam na pierwszy raport urządzenia."}
        </div>
      )}
      <Metrics
        samples={samples}
        last={last}
        live={live}
        guest={p.guest}
        now={now}
      />
      {noProbes && p.guest ? (
        <PublicHistory samples={samples} now={now} />
      ) : noProbes ? (
        <Signal samples={samples} last={last} now={now} />
      ) : (
        <Chart
          samples={samples}
          hours={hours}
          change={change}
          isDemo={isDemo}
          now={isDemo && last ? last.at : now}
        />
      )}
      <div className="bottom-grid">
        <section className="panel box">
          <div className="boxhead">
            <h2>Ostatnie zdarzenia</h2>
            {!p.guest && (
              <button className="link" onClick={() => go(2)}>
                Konsola <ArrowUpRight />
              </button>
            )}
          </div>
          {events.map((s) => (
            <div className="event" key={s.at}>
              <span className={"eventicon " + (s.state.pump ? "on" : "")}>
                {s.state.pump ? <Power /> : <PowerOff />}
              </span>
              <b>{s.state.pump ? "Włączenie" : "Wyłączenie"} pompy</b>
              <time>
                {date(s.at)} · {clock(s.at)}
              </time>
            </div>
          ))}
          {!events.length && (
            <div className="empty">Brak zmian stanu P1 w wybranym okresie</div>
          )}
        </section>
        {p.guest ? (
          <section className="panel box">
            <div className="boxhead">
              <h2>Czujniki temperatury</h2>
            </div>
            {["Piec", "Bojler"].map((name, i) => {
              const ok =
                live && (i ? last?.state.boiler : last?.state.furnace) != null;
              return (
                <div key={name} className="event">
                  <span className={"metric-icon " + (i ? "blue" : "orange")}>
                    {i ? <Droplet /> : <Flame />}
                  </span>
                  <b>{name}</b>
                  <time>{ok ? "Odczyt prawidłowy" : "Brak odczytu"}</time>
                </div>
              );
            })}
          </section>
        ) : (
          <section className="panel box">
            <div className="boxhead">
              <h2>Sterownik</h2>
              <button className="link" onClick={() => go(1)}>
                Szczegóły <ArrowUpRight />
              </button>
            </div>
            <div className="hardware">
              <Board />
              <DeviceRows sample={last} />
            </div>
          </section>
        )}
      </div>
    </>
  );
}
function Device({ p, isDemo }: { p: Panel; isDemo: boolean }) {
  const s = p.data.last;
  const rows = [
    ["Adres lokalny", s?.ip],
    [
      "Adres publiczny",
      s?.publicIp === "127.0.0.1" ? "Sieć lokalna" : s?.publicIp,
    ],
    ["Adres MAC", s?.mac],
    ["Wolna pamięć", s?.heap && Math.round(s.heap / 1024) + " KiB"],
    ["PSRAM", s?.psram != null ? Math.round(s.psram / 1048576) + " MiB" : null],
    ["Błędy odczytu", s?.errors],
    ["Powód resetu", s?.reset],
    ["Identyfikator startu", s?.boot],
  ];
  return (
    <div className="subgrid">
      <section className="panel box">
        <div className="boxhead">
          <h2>ESP32-S3</h2>
          <span className="tag">Rev D</span>
        </div>
        <div className="hardware">
          <Board />
          <DeviceRows sample={s} />
        </div>
        {rows.map(([k, v]) => (
          <div key={k} className="detail">
            {k}
            <b>{v ?? "—"}</b>
          </div>
        ))}
      </section>
      <section className="panel box control-box">
        <PanelKeys panel={p} />
        <hr />
        <h2>Diagnostyka</h2>
        <p>Komendy są wysyłane do połączonego sterownika.</p>
        <div className="buttons">
          <button
            className="secondary"
            disabled={!p.connected}
            onClick={() => p.command("device.status")}
          >
            <RefreshCw />
            Sprawdź stan
          </button>
          <button
            className="secondary"
            disabled={!p.connected || isDemo}
            onClick={() => {
              if (
                confirm(
                  "Uruchomić sterownik ponownie? Dopuszczalne wyłącznie w trybie serwisowym.",
                )
              )
                p.command("device.restart");
            }}
          >
            <RotateCcw />
            Restart
          </button>
        </div>
        {p.lines.length > 0 && !p.lines.at(-1)?.includes("Ekran ·") && (
          <pre>{p.lines.at(-1)}</pre>
        )}
      </section>
    </div>
  );
}
function Console({ p }: { p: Panel }) {
  const [logs, toggle] = useState(false);
  const out = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [p.lines]);
  useEffect(() => {
    if (!p.connected) toggle(false);
    return () => {
      if (logs && p.connected) p.command("logs.unsubscribe");
    };
  }, [p.connected, logs]);
  return (
    <section className="panel box">
      <div className="boxhead">
        <h2>Konsola urządzenia</h2>
        <button
          className="secondary"
          disabled={!p.connected}
          onClick={() => {
            if (!logs) p.command("logs.subscribe");
            toggle(!logs);
          }}
        >
          {logs ? <Square /> : <Play />}
          {logs ? "Zatrzymaj logi" : "Podgląd logów"}
        </button>
      </div>
      <pre className="terminal" ref={out}>
        {p.lines.length
          ? p.lines.join("\n")
          : "Boiler / ESP32-S3\n" +
            (p.connected ? "Wybierz komendę." : "Czekam na połączenie…")}
      </pre>
      <div className="buttons">
        {(
          [
            "device.status",
            "device.diagnostics",
            "display.press",
            "display.menu",
            "wifi.scan",
          ] as Command[]
        ).map((c) => (
          <button
            key={c}
            className="secondary"
            disabled={!p.connected}
            onClick={() => p.command(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <hr />
      <h2>Historia komend</h2>
      {p.data.events.map((e) => (
        <div className="event" key={e.id}>
          <b>{e.action}</b>
          {
            (
              { pending: "Wysłano", ok: "OK", error: "Błąd" } as Record<
                string,
                string
              >
            )[e.result]
          }
          <time>
            {date(e.at)} · {clock(e.at, true)}
          </time>
        </div>
      ))}
    </section>
  );
}
function Firmware({ p, isDemo }: { p: Panel; isDemo: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const active = p.progress != null && p.progress < 100;
  return (
    <section className="panel box">
      <div className="boxhead">
        <h2>Aktualizacja OTA</h2>
        <span className="tag">v{p.data.last?.version || "—"}</span>
      </div>
      <p>
        Wybierz podpisany obraz dla Rev D. Plik zostanie przesłany bezpośrednio
        do ESP. Pozostaw tę kartę otwartą podczas transferu.
      </p>
      <label className="drop">
        <UploadCloud />
        {file ? file.name : "Wybierz plik .ota"}
        <small>
          {file ? file.size + " B" : "Ed25519 · maks. 1700 KiB + podpis"}
        </small>
        <input
          type="file"
          accept=".ota,.bin"
          disabled={active}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (
              f.size > 1740864 ||
              new Uint8Array(await f.slice(64, 65).arrayBuffer())[0] !== 0xe9
            ) {
              setFile(null);
              p.setError("Wymagany jest podpisany obraz ESP.");
              return;
            }
            p.setError("");
            setFile(f);
          }}
        />
      </label>
      {p.progress != null && (
        <p>
          <progress value={p.progress} max={100} /> {p.progress}%
        </p>
      )}
      <div className="buttons">
        <button
          className="primary"
          disabled={isDemo || !file || !p.connected || active}
          onClick={() => {
            if (file && confirm("Rozpocząć aktualizację serwisową?"))
              p.command("ota.install", file);
          }}
        >
          Rozpocznij transfer
        </button>
        {active && (
          <button className="secondary" onClick={() => p.command("ota.cancel")}>
            Przerwij
          </button>
        )}
      </div>
      <p>
        Wymagane zasilanie serwisowe USB, nieaktywne P1 i świeże logowanie. Po
        weryfikacji obrazu wykonaj ręczny restart.
      </p>
      {p.lines.length > 0 && <pre>{p.lines.at(-1)}</pre>}
    </section>
  );
}
function PanelApp({
  isDemo,
  guest = false,
}: {
  isDemo: boolean;
  guest?: boolean;
}) {
  const getPage = () =>
    guest ? 0 : Math.max(0, paths.indexOf(location.hash.slice(1)));
  const [page, setPage] = useState(getPage),
    [menu, open] = useState(false),
    [hours, range] = useState(6),
    [now, setNow] = useState(Date.now());
  const [dark, setDark] = useState(
    localStorage.getItem("theme")
      ? localStorage.getItem("theme") === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const p = usePanel(isDemo, hours, guest);
  const go = (i: number) => {
    location.hash = paths[i];
    open(false);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const fn = () => setPage(getPage());
    window.addEventListener("hashchange", fn);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.removeEventListener("hashchange", fn);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);
  const s = p.data.last;
  return (
    <div className={guest ? "shell public" : "shell"}>
      {guest && (
        <div className="publicnav">
          <div>
            <Logo />
            <div className="actions">
              <a href="/demo" className="link demo-link">
                Demo
              </a>
              {window.isSecureContext && (
                <a href="/admin" className="secondary">
                  <LockKeyhole />
                  Admin
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {menu && (
        <button
          className="shade"
          aria-label="Zamknij menu"
          onClick={() => open(false)}
        />
      )}
      {!guest && (
        <aside className={menu ? "open" : ""}>
          <Logo />
          <div className="site">
            <div className="dotbox">
              <Cpu />
            </div>
            <div>
              <b>Kotłownia</b>
              <span>ESP32-S3 · Rev D</span>
            </div>
          </div>
          <div className="navtitle">Menu</div>
          <nav>
            {names.map((name, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={name}
                  onClick={() => go(i)}
                  aria-current={page === i ? "page" : undefined}
                >
                  <Icon />
                  {name}
                </button>
              );
            })}
          </nav>
          <div className="spacer" />
          <div className="sidefoot">
            <span className={"led " + (p.connected ? "on" : "")} />
            {p.connected ? "Połączono" : "Rozłączono"}
            <Wifi />
          </div>
          <button
            className="profile"
            onClick={() =>
              isDemo
                ? location.assign(window.isSecureContext ? "/admin" : "/")
                : go(4)
            }
          >
            <span className="avatar">{isDemo ? <Eye /> : <LockKeyhole />}</span>
            <div>
              <b>{isDemo ? "Tryb demo" : "Właściciel"}</b>
              <span>
                {isDemo
                  ? window.isSecureContext
                    ? "Zaloguj się"
                    : "Wróć do podglądu"
                  : "Zarządzaj kontem"}
              </span>
            </div>
            <ChevronRight />
          </button>
        </aside>
      )}
      <main>
        <header>
          {!guest && (
            <button
              className="icon mobile"
              title="Menu"
              onClick={() => open(true)}
            >
              <PanelLeft />
            </button>
          )}
          <div className="heading">
            <h1>
              {guest ? (
                "Kotłownia"
              ) : page === 0 ? (
                <>
                  <span className="desk">Przegląd</span>
                  <span className="phone">Kotłownia</span>
                </>
              ) : (
                names[page]
              )}
            </h1>
            <span className={"pill " + (p.connected ? "ok" : "")}>
              {" "}
              <i className={"led " + (p.connected ? "on" : "")} />
              {p.connected ? "Online" : "Offline"}
            </span>
          </div>
          <div className="topright">
            {s && (
              <span
                className="timestamp"
                data-mobile={isDemo ? "Demo" : clock(s.at, true)}
              >
                <RefreshCw />
                {isDemo ? "Dane demonstracyjne" : "Odczyt " + clock(s.at, true)}
              </span>
            )}
            <button
              className="icon theme"
              title={dark ? "Jasny motyw" : "Ciemny motyw"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </header>
        {p.error && (
          <div role="alert" className="notice">
            <TriangleAlert />
            {p.error}
            <button
              className="icon"
              title="Zamknij"
              onClick={() => p.setError("")}
            >
              <X />
            </button>
          </div>
        )}
        {
          [
            <Overview
              p={p}
              hours={hours}
              change={range}
              isDemo={isDemo}
              now={now}
              go={go}
            />,
            <Device p={p} isDemo={isDemo} />,
            <Console p={p} />,
            <Firmware p={p} isDemo={isDemo} />,
            <Settings isDemo={isDemo} />,
          ][page]
        }
      </main>
    </div>
  );
}
function Private() {
  const session = auth.useSession();
  return session.isPending ? (
    <div className="login">
      <Logo />
    </div>
  ) : session.data ? (
    <PanelApp isDemo={false} />
  ) : (
    <Login />
  );
}
createRoot(document.getElementById("root")!).render(
  location.pathname === "/demo" ? (
    <PanelApp isDemo />
  ) : location.pathname.startsWith("/admin") ? (
    <Private />
  ) : (
    <PanelApp isDemo={false} guest />
  ),
);
