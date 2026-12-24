import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { parseEnv } from "node:util";

process.umask(0o077);
mkdirSync(".local", { recursive: true, mode: 0o700 });
const file = ".local/production.env";
const fields = ["BETTER_AUTH_SECRET", "DEVICE_TOKEN", "SETUP_SECRET"];
if (!existsSync(file)) {
  if (!process.argv.includes("--initialize")) {
    throw Error(
      "Restore .local/production.env before redeploying. No keys were rotated.",
    );
  }
  writeFileSync(
    file,
    fields
      .map((name) => name + "=" + randomBytes(32).toString("hex") + "\n")
      .join(""),
    { flag: "wx", mode: 0o600 },
  );
}
chmodSync(file, 0o600);
const vars = parseEnv(readFileSync(file, "utf8"));
if (
  Object.keys(vars).length !== fields.length ||
  fields.some((name) => !/^[a-f0-9]{64}$/.test(vars[name])) ||
  new Set(Object.values(vars)).size !== fields.length
) {
  throw Error("Invalid production secrets");
}
if (fields.some((name) => name in process.env)) {
  throw Error(
    "Unset conflicting environment variables before uploading Worker secrets",
  );
}
writeFileSync(".local/production-owner-code", vars.SETUP_SECRET, {
  mode: 0o600,
});
