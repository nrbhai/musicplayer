// Builds the website version of SoundAris into dist-web/ (for Cloudflare Pages or any static host).
// Only web files are copied; desktop-app files, build tools and branding sources are left out.
// Usage: npm run build:web
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist-web");

const FILES = [
  "index.html",
  "privacy.html",
  "disclaimer.html",
  "styles.css",
  "legal.css",
  "sw.js",
  "manifest.webmanifest",
  "tricolour-wave.svg",
  "_headers",
];
const FOLDERS = ["icons", "fonts", "js"];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const f of FILES) cpSync(join(ROOT, f), join(OUT, f));
for (const d of FOLDERS) cpSync(join(ROOT, d), join(OUT, d), { recursive: true });

// Every file the service worker caches for offline use must exist, or offline install silently fails.
const sw = readFileSync(join(OUT, "sw.js"), "utf8");
const assets = [...sw.matchAll(/"\.\/([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
const missing = assets.filter((a) => !existsSync(join(OUT, a)));
if (missing.length) {
  console.error("Missing files listed in sw.js:\n  " + missing.join("\n  "));
  process.exit(1);
}
console.log(`dist-web ready: ${FILES.length} files + ${FOLDERS.join(", ")}; all ${assets.length} offline files present.`);
