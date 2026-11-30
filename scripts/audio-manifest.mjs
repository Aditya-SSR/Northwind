// Writes public/audio/music.json: tells the sound engine whether the owner dropped a custom music bed
// (public/audio/custom-music.mp3 | .ogg | .m4a) so the site never has to probe for a file that may not exist (no 404s).
// Runs automatically before `npm run dev` and `npm run build` (predev / prebuild).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "audio");
const found = ["custom-music.mp3", "custom-music.ogg", "custom-music.m4a"].find((f) => existsSync(join(dir, f))) ?? null;
const next = JSON.stringify({ custom: found }) + "\n";
const file = join(dir, "music.json");
let prev = "";
try {
  prev = readFileSync(file, "utf8");
} catch {
  /* first run */
}
if (prev !== next) writeFileSync(file, next);
console.log(found ? `[audio] custom music bed: ${found}` : "[audio] no custom music bed (generative score)");
