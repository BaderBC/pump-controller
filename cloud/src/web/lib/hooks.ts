import { useCallback, useEffect, useState } from "react";

/** State mirrored into localStorage, tolerant of private-mode failures. */
export function usePersistent<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key) as T | null;
      if (stored && allowed.includes(stored)) return stored;
    } catch {
      /* storage blocked — fall through */
    }
    return fallback;
  });

  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        /* nothing to do; the choice just won't survive a reload */
      }
    },
    [key],
  );

  return [value, set] as const;
}

/** A clock that re-renders on an interval, for "x ago" labels. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Tracks a media query, for the few places CSS alone cannot decide (chart sizing). */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(query).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

export type Theme = "system" | "light" | "dark";

export function useTheme() {
  const [theme, setTheme] = usePersistent<Theme>("theme", "system", ["system", "light", "dark"]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }, [theme]);

  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const resolve = () => setIsDark(theme === "dark" || (theme === "system" && media.matches));
    resolve();
    media.addEventListener("change", resolve);
    return () => media.removeEventListener("change", resolve);
  }, [theme]);

  return { theme, setTheme, isDark };
}
