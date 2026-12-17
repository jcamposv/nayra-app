/**
 * Compone las capturas de App Store (iPhone 6.5" y iPad 13") de un idioma a
 * partir de capturas crudas del simulador. Misma estética que las es-MX/es-ES
 * (fondo oscuro, titular en mayúsculas, marco de aparato); los adornos se
 * recortan de las capturas es-MX del repo. Ver README.md de esta carpeta.
 */
import { createRequire } from "node:module";
import { mkdirSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
const REPO = process.cwd();
const HERE = new URL(".", import.meta.url).pathname;
const RAW_ROOT = process.env.RAW_ROOT ?? "/tmp/nayra-store-raw";
const sharp = createRequire(REPO + "/package.json")("sharp");

const ES = `${REPO}/store/apple/screenshot/es-MX`;
const CREAM = { r: 253, g: 239, b: 227 };
const SERIF = "Instrument Serif";
const SANS = "Instrument Sans";

const TEXT = {
  "en-US": {
    intro: ["YOUR PHOTOS,", "ALWAYS AT", "HAND"], sub: ["Your session gallery,", "on your phone"],
    access: ["ENTER", "YOUR CODE"], get: ["GET THE", "APP NOW"],
    viewer: ["FULL-SCREEN", "PHOTOS"], gallery: ["GALLERY &", "SELECTION"], download: ["DOWNLOAD"],
  },
  "pt-BR": {
    intro: ["SUAS FOTOS,", "SEMPRE", "À MÃO"], sub: ["A galeria da sua sessão,", "no seu celular"],
    access: ["DIGITE", "SEU CÓDIGO"], get: ["BAIXE O", "APP AGORA"],
    viewer: ["FOTO EM", "TELA CHEIA"], gallery: ["GALERIA E", "SELEÇÃO"], download: ["DOWNLOAD"],
  },
};

const bgSvg = (W, H) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#111111"/><stop offset="1" stop-color="#1b1b1d"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`);

/** Texto con PIL (librsvg no resuelve las fuentes del repo en macOS): líneas centradas, reducidas hasta caber en maxW. */
const FONTS = { [SERIF]: `${REPO}/assets/fonts/InstrumentSerif-Regular.ttf`, [SANS]: `${REPO}/assets/fonts/InstrumentSans-Regular.ttf` };
let seq = 0;
async function lines(arr, size, { canvasW, maxW, family = SERIF, color = CREAM, lh = 1.02 } = {}) {
  const out = `/tmp/nayra-txt-${process.pid}-${seq++}.png`;
  const res = JSON.parse(execFileSync("python3", ["-I", `${HERE}txt.py`, JSON.stringify({ font: FONTS[family], size, lines: arr, canvasW, maxW, lh, color: [color.r, color.g, color.b], out })]).toString());
  const buf = await sharp(out).png().toBuffer();
  rmSync(out);
  return { buf, w: canvasW, h: res.h, size: res.size, textH: res.bottom - res.top, top: res.top };
}

/** Ornamento de las capturas es-MX: se recorta y la luminancia pasa a alfa. */
async function ornament(file, box, scale = 1, blank = null) {
  const lo = 50;
  let crop = await sharp(`${ES}/${file}`).extract(box).toBuffer();
  // `blank` tapa un rectángulo del recorte (restos del aparato de la captura es-MX que no son del adorno)
  if (blank) crop = await sharp(crop).composite([{ input: { create: { width: blank.w, height: blank.h, channels: 3, background: "#000" } }, left: blank.x, top: blank.y }]).toBuffer();
  const g = await sharp(crop).greyscale().linear(255 / 150, -lo * (255 / 150)).raw().toBuffer();
  const { width, height } = box;
  const rgb = await sharp({ create: { width, height, channels: 3, background: CREAM } }).raw().toBuffer();
  let img = sharp(rgb, { raw: { width, height, channels: 3 } }).joinChannel(g, { raw: { width, height, channels: 1 } });
  let out = await img.png().toBuffer();
  if (scale !== 1) out = await sharp(out).resize({ width: Math.round(width * scale) }).png().toBuffer();
  return out;
}

const roundMask = (w, h, r) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);

/** El simulador de iPad dibuja el tirador de tamaño de ventana en la esquina inferior derecha: se tapa repitiendo hacia la derecha el píxel de cada fila. */
async function clearResizeHandle(buf, w, h) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const ch = info.channels, size = 110;
  for (let y = h - size; y < h; y++) {
    const src = (y * w + (w - size - 4)) * ch;
    for (let x = w - size; x < w; x++) for (let c = 0; c < ch; c++) data[(y * w + x) * ch + c] = data[src + c];
  }
  return sharp(data, { raw: { width: w, height: h, channels: ch } }).png().toBuffer();
}

/** Aparato: marco negro con borde y, en iPhone, la isla. El alto se corta en el lienzo. */
async function device(rawFile, { outerW, bezel, screenRadiusK, island, rawW, rawH }) {
  const screenW = outerW - 2 * bezel;
  const screenH = Math.round((screenW * rawH) / rawW);
  const outerH = screenH + 2 * bezel;
  const sr = Math.round(screenW * screenRadiusK);
  const or = sr + bezel;
  let rawBuf = await sharp(rawFile).removeAlpha().png().toBuffer();
  if (!island) rawBuf = await clearResizeHandle(rawBuf, rawW, rawH);
  let screen = await sharp(rawBuf).resize({ width: screenW, height: screenH }).png().toBuffer();
  screen = await sharp(screen).composite([{ input: roundMask(screenW, screenH, sr), blend: "dest-in" }]).png().toBuffer();
  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${outerW}" height="${outerH}">
    <rect x="1.5" y="1.5" width="${outerW - 3}" height="${outerH - 3}" rx="${or}" fill="#050505" stroke="#4a4a4d" stroke-width="3"/>
    <rect x="${bezel * 0.45}" y="${bezel * 0.45}" width="${outerW - bezel * 0.9}" height="${outerH - bezel * 0.9}" rx="${or - bezel * 0.45}" fill="none" stroke="#1c1c1e" stroke-width="2"/>
  </svg>`);
  const layers = [{ input: frame, left: 0, top: 0 }, { input: screen, left: bezel, top: bezel }];
  if (island) {
    const iw = Math.round(screenW * 0.285), ih = Math.round(iw * 0.30);
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${iw}" height="${ih}"><rect width="${iw}" height="${ih}" rx="${ih / 2}" fill="#000"/></svg>`), left: bezel + Math.round((screenW - iw) / 2), top: bezel + Math.round(screenW * 0.027) });
  }
  const buf = await sharp({ create: { width: outerW, height: outerH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png().toBuffer();
  return { buf, w: outerW, h: outerH };
}

const FAMILY = {
  iphone: {
    W: 1242, H: 2688, rawW: 1320, rawH: 2868, island: true, screenRadiusK: 0.118,
    rawDir: "iphone", titleSize: 175, titleMax: 1020,
    intro: { size: 215, max: 1000, cy: 850, subSize: 56, subCy: 1370, logo: { esFile: "APP_IPHONE_65/1-ios.png", box: { left: 100, top: 1600, width: 1050, height: 420 }, x: 100, y: 1600 } },
    access: { size: 235, max: 900, cy: 540, dev: { outerW: 1080, bezel: 26, top: 860 }, leaves: { box: { left: 850, top: 0, width: 392, height: 320 }, x: 850, y: 0, scale: 1 } },
    shot: { dev: { outerW: 800, bezel: 22, top: 150 }, cy: 2150 },
    sunburst: { box: { left: 915, top: 2350, width: 255, height: 310 }, x: 1053, y: 2345, scale: 0.7 },
    arrow: { box: { left: 30, top: 1895, width: 200, height: 435 }, x: 30, y: 1984, scale: 0.7 },
    ext: "ios",
  },
  ipad: {
    W: 2064, H: 2752, rawW: 2064, rawH: 2752, island: false, screenRadiusK: 0.05,
    rawDir: "ipad", titleSize: 235, titleMax: 1700,
    intro: { size: 250, max: 1500, cy: 800, subSize: 78, subCy: 1450, logo: { esFile: "APP_IPAD_PRO_3GEN_129/1-ipad.png", box: { left: 420, top: 1640, width: 1130, height: 440 }, x: 420, y: 1640 } },
    access: { size: 300, max: 1500, cy: 430, dev: { outerW: 1700, bezel: 50, top: 780 }, leaves: { box: { left: 850, top: 0, width: 392, height: 320 }, x: 1633, y: 0, scale: 1.1, esFile: "APP_IPHONE_65/2-ios.png" } },
    shot: { dev: { outerW: 1500, bezel: 56, top: 120 }, cy: 2430 },
    sunburst: { box: { left: 915, top: 2350, width: 255, height: 310 }, x: 1663, y: 2400, scale: 0.9, esFile: "APP_IPHONE_65/4-ios.png" },
    arrow: { box: { left: 30, top: 1895, width: 200, height: 435 }, x: 250, y: 2255, scale: 1.0, esFile: "APP_IPHONE_65/5-ios.png" },
    ext: "ipad",
  },
};
const ARR = { iphone: "APP_IPHONE_65", ipad: "APP_IPAD_PRO_3GEN_129" };

async function build(locale, fam, kind, rawDir) {
  const F = FAMILY[fam], T = TEXT[locale];
  const comps = [{ input: bgSvg(F.W, F.H), left: 0, top: 0 }];
  const raw = (n) => `${rawDir}/${n}.png`;
  const place = async (arr, size, max, cy, opts) => {
    const r = await lines(arr, size, { canvasW: F.W, maxW: max, ...opts });
    comps.push({ input: r.buf, left: Math.round((F.W - r.w) / 2), top: Math.round(cy - r.top - r.textH / 2) });
    return r;
  };
  if (kind === "intro") {
    await place(T.intro, F.intro.size, F.intro.max, F.intro.cy);
    await place(T.sub, F.intro.subSize, F.W * 0.8, F.intro.subCy, { family: SANS, color: { r: 201, g: 206, b: 212 }, lh: 1.3 });
    const lg = F.intro.logo;
    comps.push({ input: await ornament(lg.esFile, lg.box), left: lg.x, top: lg.y });
  } else if (kind === "access" || kind === "get") {
    await place(kind === "get" ? T.get : T.access, F.access.size, F.access.max, F.access.cy);
    const d = await device(raw("01-acceso"), { ...F.access.dev, screenRadiusK: F.screenRadiusK, island: F.island, rawW: F.rawW, rawH: F.rawH });
    comps.push({ input: d.buf, left: Math.round((F.W - d.w) / 2), top: F.access.dev.top });
    const lv = F.access.leaves;
    comps.push({ input: await ornament(lv.esFile ?? "APP_IPHONE_65/2-ios.png", lv.box, lv.scale), left: lv.x, top: lv.y });
  } else {
    const map = { viewer: "03-visor", gallery: "02-galeria", download: "04-descarga" };
    const d = await device(raw(map[kind]), { ...F.shot.dev, screenRadiusK: F.screenRadiusK, island: F.island, rawW: F.rawW, rawH: F.rawH });
    comps.push({ input: d.buf, left: Math.round((F.W - d.w) / 2), top: F.shot.dev.top });
    const devBottom = F.shot.dev.top + d.h;
    const cy = Math.max(F.shot.cy, devBottom + (F.H - devBottom) / 2);
    await place(T[kind], F.titleSize, F.titleMax, cy);
    if (kind === "gallery") { const s = F.sunburst; comps.push({ input: await ornament(s.esFile ?? "APP_IPHONE_65/4-ios.png", s.box, s.scale), left: s.x, top: s.y }); }
    if (kind === "download") { const a = F.arrow; comps.push({ input: await ornament(a.esFile ?? "APP_IPHONE_65/5-ios.png", a.box, a.scale, { x: 140, y: 0, w: 60, h: 100 }), left: a.x, top: a.y }); }
  }
  return sharp({ create: { width: F.W, height: F.H, channels: 3, background: "#111" } }).composite(comps);
}

// Orden y nombres como en es-MX: el número es el archivo, el orden va en store.config.json.
const SLOTS = {
  iphone: { 1: "intro", 2: "access", 3: "gallery", 4: "viewer", 5: "download" },
  ipad: { 1: "intro", 2: "get", 3: "gallery", 4: "viewer", 5: "download" },
};
// uso: node scripts/store-apple/compose.mjs <en-US|pt-BR> [carpeta de salida]
const [, , locale, outRoot = `${REPO}/store/apple/screenshot`] = process.argv;
const dirs = { iphone: `${RAW_ROOT}/${locale}/iphone`, ipad: `${RAW_ROOT}/${locale}/ipad` };
for (const fam of ["iphone", "ipad"]) {
  const out = `${outRoot}/${locale}/${ARR[fam]}`;
  mkdirSync(out, { recursive: true });
  for (const [n, kind] of Object.entries(SLOTS[fam])) {
    if (fam === "ipad" && kind === "get" && !existsSync(dirs.ipad + "/01-acceso.png")) continue;
    const img = await build(locale, fam, kind, dirs[fam]);
    const file = `${out}/${n}-${FAMILY[fam].ext}.jpg`;
    await img.jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(file);
    console.log(file.replace(REPO + "/", ""));
  }
}
