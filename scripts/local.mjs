import { randomBytes } from "node:crypto";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
const secret = () => randomBytes(32).toString("hex");
mkdirSync(".local", { recursive: true, mode: 0o700 });
if (!existsSync(".dev.vars")) {
  const code = secret();
  writeFileSync(
    ".dev.vars",
    `ORIGIN=http://localhost:8787
BETTER_AUTH_SECRET=${secret()}
SETUP_SECRET=${code}
DEVICE_TOKEN=${secret()}
`,
    { mode: 0o600, flag: "wx" },
  );
  writeFileSync(".local/owner-code", code, { mode: 0o600, flag: "wx" });
}
console.log("Kod pierwszego klucza dostępu znajduje się w .local/owner-code");
