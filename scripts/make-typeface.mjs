// Dev-time: convert Monument Extended (woff2) into a compact three.js typeface JSON
// (the format FontLoader / TextGeometry / Font.generateShapes expect).
//
//   npm i --no-save opentype.js wawoff2
//   node scripts/make-typeface.mjs [in.woff2] [out.json]
//
// Defaults: public/fonts/MonumentExtended-Regular-v1.woff2 -> public/fonts/monument-extended.typeface-v1.json
//
// Only the glyphs the 3D intro needs are kept: A-Z, 0-9, space, hyphen, period.
// Outlines are rescaled to resolution 1000 and rounded to integers; cubic segments are kept as 'b',
// quadratic ones as 'q' (note the three.js order: END point first, then the control point(s)).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const opentype = require("opentype.js");
const wawoff2 = require("wawoff2");

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const inFile = process.argv[2] || path.join(root, "public/fonts/MonumentExtended-Regular-v1.woff2");
const outFile = process.argv[3] || path.join(root, "public/fonts/monument-extended.typeface-v1.json");

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -.";
const RES = 1000;

const ttf = await wawoff2.decompress(fs.readFileSync(inFile));
const ab = ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength);
const font = opentype.parse(ab);
const k = RES / font.unitsPerEm;
const r = (v) => Math.round(v * k);

const glyphs = {};
let yMin = Infinity;
let yMax = -Infinity;
let xMin = Infinity;
let xMax = -Infinity;
for (const ch of CHARS) {
  const g = font.charToGlyph(ch);
  if (!g || g.index === 0) {
    console.warn("missing glyph", JSON.stringify(ch));
    continue;
  }
  const out = [];
  for (const c of g.path.commands) {
    switch (c.type) {
      case "M":
        out.push("m", r(c.x), r(c.y));
        break;
      case "L":
        out.push("l", r(c.x), r(c.y));
        break;
      case "Q":
        out.push("q", r(c.x), r(c.y), r(c.x1), r(c.y1));
        break;
      case "C":
        out.push("b", r(c.x), r(c.y), r(c.x1), r(c.y1), r(c.x2), r(c.y2));
        break;
      default:
        break; // 'Z': three closes each sub-path itself
    }
  }
  const bb = g.getBoundingBox();
  const has = out.length > 0;
  if (has) {
    xMin = Math.min(xMin, r(bb.x1));
    xMax = Math.max(xMax, r(bb.x2));
    yMin = Math.min(yMin, r(bb.y1));
    yMax = Math.max(yMax, r(bb.y2));
  }
  glyphs[ch] = {
    ha: r(g.advanceWidth),
    x_min: has ? r(bb.x1) : 0,
    x_max: has ? r(bb.x2) : 0,
    o: out.join(" "),
  };
}

const capH = glyphs.H ? Math.round((font.charToGlyph("H").getBoundingBox().y2 || 0) * k) : 700;
const json = {
  glyphs,
  familyName: "Monument Extended",
  ascender: r(font.ascender),
  descender: r(font.descender),
  underlinePosition: -100,
  underlineThickness: 50,
  boundingBox: { yMin, xMin, yMax, xMax },
  resolution: RES,
  capHeight: capH,
  original_font_information: { note: "Monument Extended Regular, subset A-Z 0-9 space - . (scripts/make-typeface.mjs)" },
};

const text = JSON.stringify(json);
fs.writeFileSync(outFile, text);
console.log(`wrote ${path.relative(root, outFile)}: ${text.length} bytes, ${Object.keys(glyphs).length} glyphs, capHeight ${capH}, em ${font.unitsPerEm}`);
