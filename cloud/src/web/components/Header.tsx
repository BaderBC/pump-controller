import type { PumpState } from "../../shared/types";
import type { Connection } from "../lib/useLive";
import type { Lang, Strings } from "../lib/i18n";
import type { Theme } from "../lib/hooks";

interface Props {
  title: string;
  state: PumpState | null;
  connection: Connection;
  s: Strings;
  lang: Lang;
  onLang: (lang: Lang) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
}

export function Header({ title, state, connection, s, lang, onLang, theme, onTheme }: Props) {
  const health = state?.health ?? "unknown";
  const live = connection === "live" && health === "online";

  // Colour never carries the state alone — it always sits beside its label.
  const tone =
    health === "online" ? "var(--good)" : health === "stale" ? "var(--warning)" : "var(--critical)";
  const label =
    health === "online"
      ? connection === "live"
        ? s.live
        : s.healthOnline
      : health === "stale"
        ? s.healthStale
        : health === "offline"
          ? s.healthOffline
          : connection === "offline"
            ? s.noSignal
            : s.reconnecting;

  return (
    <header className="sticky top-0 z-10 border-b border-hairline bg-page/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
        <h1 className="text-base font-semibold tracking-tight">{title}</h1>

        <p className="flex min-w-0 items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-xs text-ink-secondary">
          <span
            className={`relative flex size-2 shrink-0 rounded-full ${live ? "pulse-ring" : ""}`}
            style={{ color: tone }}
            aria-hidden="true"
          >
            <span className="size-2 rounded-full" style={{ background: tone }} />
          </span>
          <span className="truncate">{label}</span>
        </p>

        <div className="ml-auto flex items-center gap-1.5">
          <Segmented
            value={lang}
            options={[
              { value: "pl", label: "PL" },
              { value: "en", label: "EN" },
            ]}
            onChange={onLang}
            ariaLabel="Language"
          />
          <ThemeButton theme={theme} onTheme={onTheme} s={s} />
        </div>
      </div>
    </header>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex rounded-full border border-hairline bg-surface p-0.5"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
              selected ? "bg-sunken text-ink" : "text-ink-muted hover:text-ink-secondary"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function ThemeButton({
  theme,
  onTheme,
  s,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  s: Strings;
}) {
  // system → dark → light → system, so the OS setting stays reachable.
  const next: Theme = theme === "system" ? "dark" : theme === "dark" ? "light" : "system";

  return (
    <button
      type="button"
      onClick={() => onTheme(next)}
      title={theme === "light" ? s.themeLight : theme === "dark" ? s.themeDark : "Auto"}
      aria-label={theme === "light" ? s.themeLight : theme === "dark" ? s.themeDark : "Auto"}
      className="flex size-8 items-center justify-center rounded-full border border-hairline bg-surface text-ink-secondary transition-colors hover:text-ink"
    >
      {theme === "system" ? <AutoIcon /> : theme === "dark" ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}

const iconProps = {
  viewBox: "0 0 20 20",
  className: "size-4",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const SunIcon = () => (
  <svg {...iconProps}>
    <circle cx="10" cy="10" r="3.6" />
    <path d="M10 2.2v1.6M10 16.2v1.6M2.2 10h1.6M16.2 10h1.6M4.5 4.5l1.1 1.1M14.4 14.4l1.1 1.1M15.5 4.5l-1.1 1.1M5.6 14.4l-1.1 1.1" />
  </svg>
);

const MoonIcon = () => (
  <svg {...iconProps}>
    <path d="M16 11.7A6.6 6.6 0 0 1 8.3 4a6.6 6.6 0 1 0 7.7 7.7Z" />
  </svg>
);

const AutoIcon = () => (
  <svg {...iconProps}>
    <circle cx="10" cy="10" r="6.4" />
    <path d="M10 3.6v12.8" />
    <path d="M10 3.6a6.4 6.4 0 0 1 0 12.8Z" fill="currentColor" stroke="none" />
  </svg>
);
