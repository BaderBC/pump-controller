import { useRef } from "react";
import { Menu, Sun } from "lucide-react";
import type { Panel } from "./usePanel";

function Key({ light, panel }: { light: boolean; panel: Panel }) {
  const start = useRef<number | null>(null);
  const idle = panel.progress == null || panel.progress === 100;
  const Icon = light ? Sun : Menu;
  const label = light ? "Przycisk podświetlenia" : "Przycisk menu";
  return (
    <button
      type="button"
      className="panel-key"
      disabled={!panel.connected || !idle}
      onPointerDown={(e) => {
        if (e.isPrimary && e.button === 0) start.current = performance.now();
      }}
      onPointerCancel={() => (start.current = null)}
      onPointerLeave={(e) => {
        if (e.buttons !== 0) start.current = null;
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === " " && !e.repeat) start.current = performance.now();
        if (e.key === "Enter" && e.repeat) e.preventDefault();
      }}
      onBlur={() => (start.current = null)}
      onClick={() => {
        const held =
          start.current != null && performance.now() - start.current >= 700;
        start.current = null;
        panel.command(
          light
            ? held
              ? "display.home"
              : "display.press"
            : held
              ? "display.detail"
              : "display.menu",
        );
      }}
    >
      <Icon />
      <span>{label}</span>
    </button>
  );
}
export function PanelKeys({ panel }: { panel: Panel }) {
  return (
    <>
      <h2>Wyświetlacz</h2>
      <div className="panel-keys">
        <Key panel={panel} light />
        <Key panel={panel} light={false} />
      </div>
      <p className="key-help">
        Słońce wybudza lub wygasza ekran, a menu zmienia widok. Przytrzymaj
        słońce przez 0,7 s, by wrócić do temperatur. Przytrzymaj menu, by
        zmienić wariant widoku.
      </p>
      {panel.screenReply && (
        <div className="key-reply" role="status">
          {panel.screenReply}
        </div>
      )}
    </>
  );
}
