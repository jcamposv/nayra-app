import http from "node:http";
import { createRequire } from "node:module";
const sharp = createRequire(process.cwd() + "/package.json")("sharp");
import { readFileSync } from "node:fs";
/**
 * API de demostración del modo cliente (`/api/client/v1`) para tomar capturas
 * sin tocar producción ni galerías reales:
 *
 *   LANG_DEMO=en|pt-BR|es node scripts/store-apple/mock-api.mjs
 *   EXPO_PUBLIC_API_URL=http://localhost:3999 npx expo start --dev-client
 *
 * Las 4 fotos salen de las capturas crudas de la galería de QA (store/raw),
 * que ya llevan marca de agua: no hay fotos de clientes.
 */
import { mkdirSync } from "node:fs";
const LANG = process.env.LANG_DEMO ?? "en";
const PHOTOS = "/tmp/nayra-demo-photos";
const T = {
  en: { title: "Ana & Daniel's Wedding", studio: "Luz Studio" },
  "pt-BR": { title: "Casamento de Ana e Daniel", studio: "Luz Estúdio" },
  es: { title: "Boda de Ana y Daniel", studio: "Estudio Luz" },
}[LANG];
const PORT = 3999, BASE = `http://localhost:${PORT}`;
mkdirSync(PHOTOS, { recursive: true });
{
  const k = 1320 / 500, R = "store/raw/";
  const box = (x, y, w, h, i = 8) => ({ left: Math.round((x + i) * k), top: Math.round((y + i) * k), width: Math.round((w - 2 * i) * k), height: Math.round((h - 2 * i) * k) });
  const jobs = [
    [R + "03-visor.png", { left: 0, top: Math.round(167 * k), width: 1320, height: Math.round(751 * k) }, "f1"],
    [R + "02-galeria.png", box(255, 272, 236, 286), "f2"],
    [R + "02-galeria.png", box(10, 636, 235, 286), "f3"],
    [R + "02-galeria.png", { left: Math.round(263 * k), top: Math.round(644 * k), width: Math.round(220 * k), height: Math.round(104 * k) }, "f4"],
  ];
  for (const [file, region, id] of jobs) await sharp(file).extract(region).jpeg({ quality: 88 }).toFile(`${PHOTOS}/${id}.jpg`);
}
const dims = {};
for (const id of ["f1","f2","f3","f4"]) { const m = await sharp(`${PHOTOS}/${id}.jpg`).metadata(); dims[id] = [m.width, m.height]; }
const ids = ["f1", "f2", "f3", "f4"];
const selected = new Set(["f1", "f3"]);
const exp = () => new Date(Date.now() + 86400e3 * 30).toISOString();
const sig = (id) => ({ id, url: `${BASE}/img/${id}.jpg`, expiresAt: exp(), code: String(ids.indexOf(id) + 1).padStart(3, "0") });
const body = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(b ? JSON.parse(b) : {}); } catch { r(null); } }); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, BASE);
  const json = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (u.pathname.startsWith("/img/")) {
    const id = u.pathname.slice(5).replace(/\.jpg$/, "");
    if (!Object.hasOwn(dims, id)) return json({ error: "not_found" }, 404);
    res.writeHead(200, { "content-type": "image/jpeg" });
    return res.end(readFileSync(`${PHOTOS}/${id}.jpg`));
  }
  const p = u.pathname.replace("/api/client/v1", "");
  console.log(req.method, p);
  const b = req.method === "POST" ? await body(req) : {};
  if (b === null) return json({ error: "invalid_request" }, 400);
  if (p === "/session") return json({ session: { token: "demo", expiresAt: exp() }, gallery: { id: "demo", title: T.title, studioName: T.studio } });
  if (p === "/gallery") return json({
    gallery: { id: "demo", title: T.title, status: "published", selectionLimit: 3, extraPhotoPriceCents: null, currency: "USD", expiresAt: null, selectionSubmittedAt: null, hasCover: false, favoritesEnabled: true, coverThumb: null, searchEnabled: false },
    studio: { name: T.studio, logoUrl: null, branded: false },
    photos: ids.map((id, i) => ({ id, w: dims[id][0], h: dims[id][1], position: i, code: String(i + 1).padStart(3, "0"), sectionId: null })),
    selectedPhotoIds: [...selected], thumbs: ids.map(sig),
  });
  if (p === "/photo-urls") return Array.isArray(b.ids) ? json({ urls: b.ids.map(sig), missing: [] }) : json({ error: "invalid_request" }, 400);
  if (p.startsWith("/photos/")) { const id = p.split("/")[2]; return json({ url: `${BASE}/img/${id}.jpg`, expiresAt: exp(), width: (dims[id] ?? dims.f1)[0], height: (dims[id] ?? dims.f1)[1] }); }
  if (p === "/selections/toggle") { selected.has(b.photoId) ? selected.delete(b.photoId) : selected.add(b.photoId); return json({ selected: selected.has(b.photoId), count: selected.size }); }
  if (p === "/downloads/redeem" || p === "/downloads") return json({ grant: "g", expiresAt: exp(), zipUrl: `${BASE}/img/f1.jpg`, items: ids.slice(0, 2).map((id, i) => ({ name: `${id}.jpg`, url: `${BASE}/img/${id}.jpg`, code: String(i + 1).padStart(3, "0"), photoId: id })) });
  if (p === "/gallery/cover") return json({ url: `${BASE}/img/f1.jpg`, expiresAt: exp() });
  json({ error: "not_found" }, 404);
}).listen(PORT, "127.0.0.1", () => console.log("mock on", PORT));
