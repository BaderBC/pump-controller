import { createAuthClient } from "better-auth/react";
import { passkeyClient } from "@better-auth/passkey/client";
import { useEffect, useState } from "react";
import {
  Fingerprint,
  ArrowRight,
  Plus,
  Trash2,
  LogOut,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
export const auth = createAuthClient({ plugins: [passkeyClient()] });
export function Logo() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" />
      Boiler
    </div>
  );
}
export function Login() {
  const [first, setup] = useState<boolean | null>(null),
    [code, input] = useState(""),
    [busy, wait] = useState(false),
    [error, message] = useState("");
  useEffect(() => {
    fetch("/api/bootstrap")
      .then((r) => r.json() as Promise<{ claimed: boolean }>)
      .then((r) => setup(!r.claimed))
      .catch(() => message("Brak połączenia z serwerem"));
  }, []);
  async function login() {
    wait(true);
    message("");
    try {
      if (first) {
        const res = await fetch("/api/bootstrap", {
          method: "POST",
          headers: { "x-setup-code": code.trim() },
        });
        if (!res.ok)
          throw Error("Kod instalacyjny jest nieprawidłowy lub został użyty.");
      }
      const result = first
        ? await auth.passkey.addPasskey({
            name: "Klucz właściciela",
            createSession: true,
          })
        : await auth.signIn.passkey();
      if (result.error)
        throw Error("Nie udało się potwierdzić klucza. Spróbuj ponownie.");
      location.replace("/admin");
    } catch (e) {
      message(String(e instanceof Error ? e.message : e));
      wait(false);
    }
  }
  return (
    <div className="login">
      <div className="loginbox">
        <Logo />
        <div className="lock">
          <Fingerprint />
        </div>
        <h1>{first ? "Skonfiguruj dostęp" : "Panel właściciela"}</h1>
        <p>
          {first
            ? "Wprowadź jednorazowy kod instalacyjny i utwórz pierwszy klucz dostępu."
            : "Potwierdź swoją tożsamość kluczem dostępu."}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            login();
          }}
        >
          {first && (
            <input
              autoComplete="off"
              type="password"
              placeholder="Kod instalacyjny"
              aria-label="Kod instalacyjny"
              required
              value={code}
              onChange={(e) => input(e.target.value)}
            />
          )}
          <button className="primary" disabled={busy || first === null}>
            <Fingerprint />
            {busy
              ? "Potwierdź na urządzeniu…"
              : first
                ? "Utwórz klucz dostępu"
                : "Zaloguj się kluczem"}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        <a href="/">
          Wróć do podglądu <ArrowRight />
        </a>
      </div>
    </div>
  );
}
export function Settings({ isDemo }: { isDemo: boolean }) {
  const [keys, setKeys] = useState<{ name?: string | null; id: string }[]>([]),
    [err, msg] = useState("");
  async function reload() {
    const r = await auth.passkey.listUserPasskeys();
    setKeys(r.data || []);
  }
  useEffect(() => {
    if (!isDemo) reload();
  }, []);
  return (
    <section className="panel box">
      <div className="boxhead">
        <h2>Klucze dostępu</h2>
        <ShieldCheck />
      </div>
      <p>
        Logowanie tylko z użyciem passkey. Zachowaj co najmniej jeden klucz
        właściciela.
      </p>
      {isDemo && <p>Zmiany zabezpieczeń są wyłączone w wersji demo.</p>}
      {keys.map((k) => (
        <div className="keyline" key={k.id}>
          <KeyRound />
          {k.name || "Klucz dostępu"}
          <button
            disabled={keys.length <= 1}
            className="icon"
            title="Usuń klucz"
            onClick={async () => {
              if (confirm("Usunąć ten klucz dostępu?")) {
                const r = await auth.passkey.deletePasskey({ id: k.id });
                if (r.error) msg("Zaloguj się ponownie.");
                reload();
              }
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <div className="buttons">
        <button
          disabled={isDemo}
          className="primary"
          onClick={async () => {
            const name = prompt("Nazwa klucza");
            if (name) {
              const r = await auth.passkey.addPasskey({ name });
              if (r.error)
                msg("Nie udało się dodać klucza. Zaloguj się ponownie.");
              reload();
            }
          }}
        >
          <Plus />
          Dodaj klucz
        </button>
        <button
          className="secondary"
          onClick={async () => {
            if (!isDemo) await auth.signOut();
            location.href = "/";
          }}
        >
          <LogOut />
          {isDemo ? "Opuść demo" : "Wyloguj"}
        </button>
      </div>
      {err && <p>{err}</p>}
    </section>
  );
}
