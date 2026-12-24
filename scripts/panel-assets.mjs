// Bake anti-aliased Geist glyphs into 4-bit coverage maps for RGB565 rendering.
// No network or font rasterizer needed on the MCU or when compiling firmware.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const fonts = ["latin", "latin-ext"].map((s) =>
  readFileSync(
    "node_modules/@fontsource-variable/geist/files/geist-" +
      s +
      "-wght-normal.woff2",
  ).toString("base64"),
);
const chrome = await chromium.launch({ channel: "chrome" });
const page = await chrome.newPage();
const bytes = await page.evaluate(async (fonts) => {
  for (const [i, v] of fonts.entries()) {
    const face = new FontFace(
      "Meter" + i,
      "url(data:font/woff2;base64," + v + ")",
      { weight: "100 900" },
    );
    document.fonts.add(await face.load());
  }
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const out = [];
  const push16 = (n) => out.push(n & 255, n >> 8);
  for (const [size, weight] of [
    [13, 540],
    [16, 580],
    [18, 630],
    [26, 610],
    [39, 650],
    [54, 650],
  ]) {
    const chars =
      size >= 26
        ? "0123456789−+,°—"
        : " 0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZĄĆĘŁŃÓŚŹŻąćęłńóśźż°—−+·:.,/?!%";
    g.font = weight + " " + size + "px Meter0, Meter1";
    push16(chars.length);
    const bitmap = [];
    for (const char of chars) {
      g.clearRect(0, 0, 96, 96);
      g.fillText(char, 8, 66);
      let l = 95,
        t = 95,
        r = 0,
        b = 0;
      const px = g.getImageData(0, 0, 96, 96).data;
      for (let i = 3; i < px.length; i += 4)
        if (px[i] >= 9) {
          const x = (i >> 2) % 96,
            y = Math.floor(i / 384);
          l = Math.min(l, x);
          r = Math.max(r, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
      const w = Math.max(0, r - l + 1),
        h = Math.max(0, b - t + 1);
      push16(char.charCodeAt(0));
      out.push(Math.round(g.measureText(char).width), l - 8, t - 66, w, h);
      push16(bitmap.length);
      for (let y = t; y <= b; y++)
        for (let x = l; x <= r; x += 2) {
          const idx = (y * 96 + x) * 4 + 3;
          bitmap.push(
            Math.round(px[idx] / 17) +
              (x < r ? Math.round(px[idx + 4] / 17) * 16 : 0),
          );
        }
    }
    push16(bitmap.length);
    out.push(...bitmap);
  }
  // Alpha and angle for one shared 270-degree dial. Store just the lit
  // pixels, grouped by row. Compare angle with the measured value at runtime.
  for (let y = -66; y <= 66; y++) {
    const pixels = [];
    for (let x = -66; x <= 66; x++) {
      const angle = (Math.atan2(y, x) + Math.PI * 1.25) % (2 * Math.PI);
      if (angle > 1.5 * Math.PI) continue;
      const alpha = Math.min(1, 3.8 - Math.abs(Math.hypot(x, y) - 62));
      if (alpha > 0)
        pixels.push(
          x + 66,
          Math.round((angle / (1.5 * Math.PI)) * 250),
          Math.round(alpha * 255),
        );
    }
    out.push(pixels.length / 3, ...pixels);
  }
  for (let i = 0; i <= 250; i++) {
    const a = Math.PI * (0.75 + (1.5 * i) / 250);
    out.push(Math.round(Math.cos(a) * 120), Math.round(Math.sin(a) * 120));
  }
  return out;
}, fonts);
await chrome.close();
writeFileSync("panel/assets/face.dat", Uint8Array.from(bytes));
