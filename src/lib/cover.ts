/**
 * Miniatura de portada en las listas de galerías (cliente y fotógrafo).
 *
 * Las URLs de R2 vienen firmadas y rotan (~2 h, estables por ventanas de
 * 30 min). La firma va en la query; la ruta es el objeto. Por eso la caché de
 * `expo-image` se indexa por la ruta: una firma nueva reusa los bytes ya
 * bajados, y si la portada cambia (otra foto, otra marca) la ruta cambia y
 * se baja la nueva.
 */

export type CoverThumb = { id: string; url: string; expiresAt: string };

/** Margen con el que una URL ya se da por caducada. */
export const COVER_RENEW_MARGIN_MS = 5 * 60 * 1000;

/**
 * La lista del fotógrafo no trae `expiresAt`: la firma dura ~2 h desde que
 * se pidió la lista. Pasado este tiempo, al volver a la pantalla se re-pide.
 */
export const STUDIO_LIST_TTL_MS = 90 * 60 * 1000;

/** Clave de caché estable para una URL firmada: sin la query de la firma. */
export function coverCacheKey(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

/** ¿Hay que pedir otra firma? Una fecha ilegible cuenta como caducada. */
export function isCoverExpired(
  cover: Pick<CoverThumb, "expiresAt">,
  now: number = Date.now(),
): boolean {
  const expiresAt = Date.parse(cover.expiresAt);
  return Number.isNaN(expiresAt) || expiresAt - COVER_RENEW_MARGIN_MS <= now;
}

/** ¿La lista del fotógrafo se pidió hace tanto que sus firmas ya no sirven? */
export function isListStale(loadedAt: number, now: number = Date.now()): boolean {
  return now - loadedAt >= STUDIO_LIST_TTL_MS;
}

/**
 * Portada a guardar a partir del manifiesto. `undefined` = el backend no
 * envía el campo (versión anterior): se conserva lo que ya hubiera.
 */
export function nextCover(
  previous: CoverThumb | null | undefined,
  incoming: CoverThumb | null | undefined,
): CoverThumb | null | undefined {
  if (incoming === undefined) return previous;
  if (incoming === null) return null;
  return { id: incoming.id, url: incoming.url, expiresAt: incoming.expiresAt };
}

/** ¿Hay que reescribir la sesión guardada? Compara por URL firmada. */
export function sameCover(
  a: CoverThumb | null | undefined,
  b: CoverThumb | null | undefined,
): boolean {
  if (a == null || b == null) return a === b;
  return a.url === b.url;
}

/**
 * Pone las `coverUrl` recién firmadas en la lista ya cargada, sin tocar el
 * resto de campos ni el orden (no se pierden páginas ni scroll). Las filas
 * que no cambian conservan su identidad, así sus filas memo no re-renderizan;
 * si nada cambió devuelve la misma lista.
 */
export function mergeCoverUrls<T extends { id: string; coverUrl?: string | null }>(
  items: T[],
  fresh: { id: string; coverUrl?: string | null }[],
): T[] {
  const urls = new Map<string, string | null>();
  for (const item of fresh) {
    if (item.coverUrl !== undefined) urls.set(item.id, item.coverUrl);
  }
  let changed = false;
  const next = items.map((item) => {
    if (!urls.has(item.id)) return item;
    const coverUrl = urls.get(item.id) ?? null;
    if (coverUrl === item.coverUrl) return item;
    changed = true;
    return { ...item, coverUrl };
  });
  return changed ? next : items;
}

/** Sin el campo (backend anterior) las favoritas siguen activas. */
export function favoritesOn(gallery: { favoritesEnabled?: boolean }): boolean {
  return gallery.favoritesEnabled !== false;
}

/** Selección enviada o galería de solo entrega: sin corazón. */
export function selectionLocked(gallery: {
  favoritesEnabled?: boolean;
  selectionSubmittedAt: string | null;
}): boolean {
  return gallery.selectionSubmittedAt != null || !favoritesOn(gallery);
}
