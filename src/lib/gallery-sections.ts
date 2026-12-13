/**
 * Galería por momentos y búsqueda (nayra#216). Lógica pura: la pantalla solo
 * pinta lo que sale de aquí. Contrato en `docs/api/galeria-momentos-busqueda.md`
 * del repo `nayra`; todo es aditivo, así que un manifiesto sin estos campos
 * se comporta como antes.
 */

export type Section = { id: string; title: string; count: number };

type SectionedPhoto = { id: string; sectionId?: string | null };

/** Grupo de las fotos sin sección (o de una sección que ya no viene). */
export const UNSECTIONED = "__unsectioned__";

export type GalleryRow<P> =
  | { type: "header"; key: string; sectionId: string; title: string | null; count: number }
  | { type: "photo"; key: string; sectionId: string; photo: P };

export type SectionedRows<P> = {
  rows: GalleryRow<P>[];
  /** Grupos en el orden en que aparecen, con el índice de su cabecera. */
  groups: { sectionId: string; title: string | null; count: number; index: number }[];
};

/**
 * Agrupa las fotos por sección, en el orden de `sections` (el del fotógrafo)
 * y conservando dentro de cada una el orden del manifiesto. Las fotos sin
 * sección van al final en un grupo sin título (`title: null`, la app pone el
 * texto). Las secciones que quedan vacías no se pintan.
 */
export function groupBySection<P extends SectionedPhoto>(
  photos: readonly P[],
  sections: readonly Section[],
): SectionedRows<P> {
  const byId = new Map<string, P[]>(sections.map((s) => [s.id, []]));
  const loose: P[] = [];
  for (const photo of photos) {
    const bucket = photo.sectionId ? byId.get(photo.sectionId) : undefined;
    (bucket ?? loose).push(photo);
  }

  const rows: GalleryRow<P>[] = [];
  const groups: SectionedRows<P>["groups"] = [];
  const push = (sectionId: string, title: string | null, list: P[]) => {
    if (list.length === 0) return;
    const index = rows.length;
    groups.push({ sectionId, title, count: list.length, index });
    rows.push({ type: "header", key: `h:${sectionId}`, sectionId, title, count: list.length });
    for (const photo of list) {
      rows.push({ type: "photo", key: photo.id, sectionId, photo });
    }
  };
  for (const section of sections) push(section.id, section.title, byId.get(section.id) ?? []);
  push(UNSECTIONED, null, loose);
  return { rows, groups };
}

/** ¿Se muestra la galería por momentos? Solo con secciones publicadas. */
export function hasSections(sections: readonly Section[] | undefined): sections is Section[] {
  return Array.isArray(sections) && sections.length > 0;
}

/**
 * ¿Merece la vista por momentos? Hace falta al menos un momento con título
 * que tenga fotos: si todo cae en «Más fotos», la galería se ve como antes.
 */
export function hasTitledGroup(groups: readonly { title: string | null }[]): boolean {
  return groups.some((group) => group.title !== null);
}

/** Tope de un salto desde un chip: pasado este tiempo manda lo visible. */
export const JUMP_MAX_MS = 3000;
/** Correcciones como mucho por salto. */
export const JUMP_MAX_FIXES = 4;

/**
 * Qué hacer con un salto a una cabecera en curso. FlashList estima el alto
 * de las filas que aún no midió, así que la posición de una cabecera lejana
 * solo se conoce al llegar: con la lista ya parada se compara el scroll
 * (`at`) con la posición medida de la cabecera (`target`) y, si no coincide,
 * se corrige. La última sección puede no llegar al tope (no hay más lista
 * debajo): por eso las correcciones tienen tope.
 */
export function jumpStep(state: {
  /** ¿Cambió el scroll desde la última mirada? */
  moved: boolean;
  at: number;
  target: number;
  fixes: number;
  elapsedMs: number;
}): "wait" | "fix" | "done" {
  if (state.elapsedMs > JUMP_MAX_MS) return "done";
  if (state.moved) return "wait";
  if (Math.abs(state.target - state.at) <= 1) return "done";
  return state.fixes < JUMP_MAX_FIXES ? "fix" : "done";
}

/** Tope de `q` en `GET /search`. */
export const SEARCH_MAX_LENGTH = 80;

/**
 * Texto listo para mandar: sin espacios sobrantes y dentro del tope. `null`
 * si no queda nada que buscar (el endpoint respondería 400).
 */
export function normalizeQuery(text: string): string | null {
  let q = text.trim().replace(/\s+/g, " ").slice(0, SEARCH_MAX_LENGTH);
  // El corte cuenta unidades UTF-16: no se deja medio emoji (un surrogado
  // alto suelto hace que `encodeURIComponent` lance).
  if (/[\uD800-\uDBFF]$/.test(q)) q = q.slice(0, -1);
  q = q.trim();
  return q.length > 0 ? q : null;
}

/**
 * Fotos de la búsqueda en el orden de la galería: el servidor no garantiza
 * orden y la app conserva el suyo. Ids que ya no están en el manifiesto se
 * ignoran.
 */
export function photosMatching<P extends { id: string }>(
  photos: readonly P[],
  photoIds: readonly string[],
): P[] {
  const wanted = new Set(photoIds);
  return photos.filter((photo) => wanted.has(photo.id));
}
