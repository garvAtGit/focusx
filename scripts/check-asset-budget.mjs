// Performance budget: every file in public/ that the app references must stay
// under MAX_BYTES. Stops multi-megabyte images (like the old 5.5 MB hero SVG)
// from shipping again. Run: node scripts/check-asset-budget.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const MAX_BYTES = 1024 * 1024; // 1 MB per referenced asset
const ASSET_EXT = new Set([".svg", ".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".mp4", ".webm"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const source = walk("src")
  .filter((f) => /\.(tsx?|jsx?|css)$/.test(f))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

const failures = [];
for (const file of walk("public")) {
  if (!ASSET_EXT.has(extname(file).toLowerCase())) continue;
  const publicPath = "/" + file.slice("public/".length).split("\\").join("/");
  if (!source.includes(`"${publicPath}"`) && !source.includes(`'${publicPath}'`) && !source.includes(`(${publicPath})`)) continue;
  const size = statSync(file).size;
  if (size > MAX_BYTES) failures.push(`${publicPath}: ${(size / 1024 / 1024).toFixed(1)} MB`);
}

if (failures.length > 0) {
  console.error(`Assets over the ${MAX_BYTES / 1024 / 1024} MB budget:\n  ` + failures.join("\n  "));
  console.error("Convert large photos to WebP/AVIF (sharp works) before referencing them.");
  process.exit(1);
}
console.log("Asset budget OK: every referenced file in public/ is under 1 MB.");
