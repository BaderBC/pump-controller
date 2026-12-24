import { readFileSync, writeFileSync } from "node:fs";
import { sign, createHash } from "node:crypto";
const image = readFileSync(
  "firmware/target/xtensa-esp32s3-espidf/release/app.bin",
);
if (
  image[0] !== 0xe9 ||
  image.length > 1740800 ||
  image.toString("ascii", 80, 93) !== "pump-firmware"
)
  throw Error("Unexpected image");
const signature = sign(
  null,
  createHash("sha256").update(image).digest(),
  readFileSync(".local/signing.pem"),
);
writeFileSync(".local/boiler.ota", Buffer.concat([signature, image]), {
  mode: 0o600,
});
console.log("Signed .local/boiler.ota");
