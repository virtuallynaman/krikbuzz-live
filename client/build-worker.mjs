import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// Include only the compiled entry points and known public artwork.
const paths = [
  "/index.html",
  "/manifest.webmanifest",
  "/fonts/adwaita-latin.woff2",
  "/ball.svg",
  "/ground.svg",
  "/mavericks.svg",
  "/blazers.svg",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable.png",
  ...readdirSync("dist/assets")
    .sort()
    .filter((name) => /\.(js|css)$/.test(name))
    .map((name) => "/assets/" + name),
];
const worker = readFileSync("worker.js", "utf8");
const hash = createHash("sha256").update(worker).update(JSON.stringify(paths));
for (const path of paths) hash.update(readFileSync("dist" + path));
writeFileSync(
  "dist/sw.js",
  `const shell = ${JSON.stringify(paths)};
const version = "${hash.digest("hex")}";
${worker}`,
);
