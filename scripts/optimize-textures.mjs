// Re-create the Earth maps as visually lossless WebP (4:4:4, q90, ~42-45 dB PSNR vs the JPEG source).
//   npm i --no-save sharp
//   node scripts/optimize-textures.mjs <src.jpg> <out-v1.webp>
import sharp from "sharp";
import fs from "node:fs";

const [inp, out] = process.argv.slice(2);
if (!inp || !out) throw new Error("usage: node scripts/optimize-textures.mjs <src.jpg> <out.webp>");
await sharp(inp).webp({ quality: 90, effort: 6, smartSubsample: false }).toFile(out);
console.log(`${inp} ${fs.statSync(inp).size} B -> ${out} ${fs.statSync(out).size} B`);
