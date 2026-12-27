// Compares pictures as og.blood reads them with what sharp makes of the same files, and tries files that are damaged or too large.
//   node check/pictures.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { reader } from "../wasm/picture.mjs";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const { Resvg } = require("@resvg/resvg-js");
const module = new WebAssembly.Module(readFileSync(new URL("../wasm/picture.wasm", import.meta.url)));
const read = reader(module);

// No two sides or corners look the same, so that a picture that is turned, flipped or cut wrongly differs a lot.
const draw = (width, height, background) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 300 200" preserveAspectRatio="none"><linearGradient id="sky" x2="1" y2="1"><stop stop-color="#fa4"/><stop offset="1" stop-color="#25c"/></linearGradient>${background ? '<rect width="300" height="200" fill="url(#sky)"/>' : ""}<circle cx="90" cy="70" r="50" fill="#2a6" opacity="0.7"/><path d="M150 190 290 150 220 40Z" fill="#c25"/><path d="M10 180C80 120 120 220 180 150" fill="none" stroke="#fff" stroke-width="6"/><rect x="250" y="10" width="40" height="14" fill="#103"/></svg>`;
  const { pixels, width: w, height: h } = new Resvg(svg).render();
  // Resvg has colors multiplied by their opacity.
  const straight = Buffer.from(pixels);
  for (let i = 0; i < straight.length; i += 4) for (let q = 0; q < 3; q++) if (straight[i + 3]) straight[i + q] = Math.min(255, Math.round((straight[i + q] * 255) / straight[i + 3]));
  return { straight, width: w, height: h, sharp: () => sharp(straight, { raw: { width: w, height: h, channels: 4 } }) };
};

/** Formats that sharp doesn't write, in their simplest form. */
const ppm = ({ straight, width, height }) => Buffer.concat([Buffer.from(`P6 ${width} ${height} 255\n`), straight.filter((_, i) => i % 4 < 3)]);
const qoi = ({ straight, width, height }) => {
  const head = Buffer.from("qoif\0\0\0\0\0\0\0\0\x04\0", "latin1");
  head.writeUInt32BE(width, 4);
  head.writeUInt32BE(height, 8);
  const pixels = Buffer.alloc(width * height * 5);
  for (let i = 0; i < width * height; i++) pixels.set([0xff, ...straight.subarray(i * 4, i * 4 + 4)], i * 5);
  return Buffer.concat([head, pixels, Buffer.from([0, 0, 0, 0, 0, 0, 0, 1])]);
};
const bmp = ({ straight, width, height }) => {
  const head = Buffer.alloc(54);
  head.write("BM");
  const line = Math.ceil((width * 3) / 4) * 4;
  [[2, 54 + line * height], [10, 54], [14, 40], [18, width], [22, height], [26, 1 + 24 * 65536], [34, line * height]].forEach(([at, value]) => head.writeUInt32LE(value, at));
  const pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let q = 0; q < 3; q++) pixels[(height - 1 - y) * line + x * 3 + q] = straight[(y * width + x) * 4 + 2 - q];
  return Buffer.concat([head, pixels]);
};

let failed = 0;
const report = (good, text) => {
  if (!good) failed++;
  console.log(`${good ? "" : "BAD "}${text}`);
};

/** The average and the largest difference of two pictures of `width`, once with their opacity multiplied in. */
const compare = (ours, theirs) => {
  let [sum, most] = [0, 0];
  for (let i = 0; i < ours.length; i++) {
    const off = i % 4 === 3 ? ours[i] - theirs[i] : (ours[i] * ours[i | 3] - theirs[i] * theirs[i | 3]) / 255;
    sum += Math.abs(off);
    most = Math.max(most, Math.abs(off));
  }
  return [sum / ours.length, most];
};
// Of pictures of 640 by 400, upright or on their side, all of these show whole pixels, so sharp doesn't round what it cuts off either.
const places = [
  { width: 96, height: 96, whole: 0 },
  { width: 240, height: 120, whole: 0 },
  { width: 240, height: 160, whole: 1 },
  { width: 80, height: 200, whole: 1 },
  { width: 320, height: 320, whole: 0 },
];
const check = async (label, file, { limit = 0.6, most: allowed = 40, at = places } = {}) => {
  let [worst, most] = [0, 0];
  for (const place of at) {
    const { width, height, whole } = place;
    const ours = read(label, file, place);
    // sharp can't read some formats, which then come with a PNG file of the same picture.
    const theirs = await sharp(file.same ?? file).autoOrient().ensureAlpha().resize(width, height, { fit: whole ? "contain" : "cover", background: "#0000", fastShrinkOnLoad: false }).raw().toBuffer();
    const [average, largest] = compare(ours, theirs);
    [worst, most] = [Math.max(worst, average), Math.max(most, largest)];
  }
  report(worst <= limit && most <= allowed, `${label}: ${worst.toFixed(2)} of 255 off on average, ${most.toFixed(0)} at most`);
};

const [photo, clear] = [draw(640, 400, true), draw(640, 400, false)];
const formats = {
  "PNG": photo.sharp().png(),
  "PNG with transparency": clear.sharp().png(),
  "PNG of 256 colors": photo.sharp().png({ palette: true }),
  "PNG, interlaced": clear.sharp().png({ progressive: true }),
  "PNG of grays": photo.sharp().removeAlpha().grayscale().png(),
  "PNG of 16 bits": photo.sharp().removeAlpha().toColorspace("rgb16").png(),
  "JPEG": photo.sharp().jpeg({ quality: 90 }),
  "JPEG, progressive": photo.sharp().jpeg({ quality: 90, progressive: true }),
  "JPEG, 4:4:4": photo.sharp().jpeg({ quality: 90, chromaSubsampling: "4:4:4" }),
  "JPEG of grays": photo.sharp().grayscale().jpeg({ quality: 90 }),
  "JPEG of CMYK": photo.sharp().removeAlpha().toColorspace("cmyk").jpeg({ quality: 95 }),
  "WebP": photo.sharp().webp({ quality: 90 }),
  "WebP with transparency": clear.sharp().webp({ quality: 90 }),
  "WebP, lossless": clear.sharp().webp({ lossless: true }),
  "GIF": clear.sharp().gif(),
};
// Of 16 bits, the lower 8 are dropped instead of rounded. sharp converts CMYK with a color profile, and og.blood without.
const limits = { "PNG of 16 bits": { limit: 0.5 }, "JPEG of CMYK": { limit: 15, most: 110 } };
for (const [label, file] of Object.entries(formats)) await check(label, await file.toBuffer(), limits[label]);
const [opaque, transparent] = [await photo.sharp().png().toBuffer(), await clear.sharp().png().toBuffer()];
for (const [label, file, same] of [["PPM", ppm(photo), opaque], ["QOI", qoi(clear), transparent], ["BMP", bmp(photo), opaque]]) await check(label, Object.assign(file, { same }));
for (let orientation = 1; orientation <= 8; orientation++) await check(`JPEG with orientation ${orientation}`, await photo.sharp().withMetadata({ orientation }).jpeg({ quality: 90 }).toBuffer());
await check("PNG with orientation 6", await photo.sharp().withMetadata({ orientation: 6 }).png().toBuffer());
await check("WebP with orientation 8", await photo.sharp().withMetadata({ orientation: 8 }).webp({ quality: 90 }).toBuffer());
await check("JPEG of 10 megapixels", await draw(4096, 2560, true).sharp().jpeg({ quality: 90 }).toBuffer());
// Here both round, each in its own way, by less than half a pixel.
await check("JPEG of odd sizes", await draw(1283, 857, true).sharp().jpeg({ quality: 90 }).toBuffer(), { limit: 2, most: 255 });
await check("PNG of 1 by 1", await draw(1, 1, true).sharp().png().toBuffer());

// Enlarged pictures, which sharp puts a part of a pixel off: 4 levels more with every pixel, in the middle of a picture of 60 by 60.
const slope = await sharp(Buffer.from(Array.from({ length: 60 * 60 * 3 }, (_, i) => (Math.floor(i / 3) % 60) * 4)), { raw: { width: 60, height: 60, channels: 3 } }).png().toBuffer();
const large = read("slope", slope, { width: 97, height: 97, whole: 0 });
const off = Math.max(...Array.from({ length: 77 }, (_, i) => Math.abs(large[(48 * 97 + i + 10) * 4] - (((i + 10.5) * 60) / 97 - 0.5) * 4)));
report(off <= 1, `Enlarged: ${off.toFixed(2)} levels off at most`);

/** What reading a file ends in, which has to be pixels or an error that names the picture. */
const outcome = (file) => {
  try {
    read("avatar", file, { width: 60, height: 40, whole: 0 });
    return "drawn";
  } catch (error) {
    return error instanceof WebAssembly.RuntimeError ? `trap: ${error.message}` : error.message;
  }
};
const plain = (width, height) => sharp({ create: { width, height, channels: 3, background: "#123" } });
const text = (value) => new TextEncoder().encode(value);
for (const [label, file, wanted] of [
  ["an HTML page", text("<!doctype html><title>Not found</title>"), /avatar isn't a PNG/u],
  ["one byte", text("x"), /avatar isn't a PNG/u],
  ["an SVG file", text('<svg xmlns="http://www.w3.org/2000/svg"/>'), /avatar isn't a PNG/u],
  ["an AVIF file", await photo.sharp().avif().toBuffer(), /avatar isn't a PNG/u],
  ["a PNG file of 3000 by 3000", await plain(3000, 3000).png().toBuffer(), /drawn/u],
  ["a PNG file of 3001 by 3000", await plain(3001, 3000).png().toBuffer(), /avatar has too many pixels/u],
  ["a JPEG file of 5000 by 5000", await plain(5000, 5000).jpeg().toBuffer(), /drawn/u],
  ["a JPEG file of 5001 by 5000", await plain(5001, 5000).jpeg().toBuffer(), /avatar has too many pixels/u],
]) report(wanted.test(outcome(file)), `${label}: ${outcome(file)}`);

// Every format cut short in many places, and with random bytes changed.
let state = 7;
const random = (n) => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
};
const [little, littleClear] = [draw(90, 60, true), draw(90, 60, false)];
const small = {
  PNG: await littleClear.sharp().png().toBuffer(),
  JPEG: await little.sharp().withMetadata({ orientation: 6 }).jpeg().toBuffer(),
  "progressive JPEG": await little.sharp().jpeg({ progressive: true }).toBuffer(),
  WebP: await littleClear.sharp().webp().toBuffer(),
  "lossless WebP": await littleClear.sharp().webp({ lossless: true }).toBuffer(),
  GIF: await littleClear.sharp().gif().toBuffer(),
  PPM: ppm(little),
  QOI: qoi(littleClear),
  BMP: bmp(little),
};
for (const [label, file] of Object.entries(small)) {
  const found = {};
  for (let i = 0; i < 400; i++) {
    const broken = Buffer.from(i % 2 ? file.subarray(0, random(file.length)) : file);
    if (i % 2 === 0) for (let k = 0; k <= random(4); k++) broken[random(broken.length)] = random(256);
    const end = outcome(broken);
    found[end] = (found[end] ?? 0) + 1;
  }
  report(!Object.keys(found).some((end) => end.startsWith("trap")), `400 damaged ${label} files: ${Object.entries(found).map(([end, n]) => `${n} ${end.replace("og: avatar ", "")}`).join(", ")}`);
}
if (failed) process.exit(1);
