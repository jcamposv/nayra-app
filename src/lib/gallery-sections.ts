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

/**
 * Posición Y de cada cabecera dentro de la lista, calculada sin medir. Imita
 * el reparto del masonry de FlashList 2 con `optimizeItemArrangement` (su
 * valor por defecto): cada foto va a la columna más baja (la primera si hay
 * empate) y una cabecera, que ocupa todas las columnas, empieza debajo de la
 * más alta. Las alturas las fija la app (foto: `round(ancho / proporción) +
 * gap`; cabecera: alto fijo), así que el salto no depende de la estimación
 * de la librería para filas que aún no se han medido.
 */
export function headerOffsets<P>(
  rows: readonly GalleryRow<P>[],
  columns: number,
  heightOf: (row: GalleryRow<P>) => number,
): Map<string, number> {
  const heights = Array<number>(Math.max(1, columns)).fill(0);
  const offsets = new Map<string, number>();
  for (const row of rows) {
    const height = heightOf(row);
    if (row.type === "header") {
      const top = Math.max(...heights);
      offsets.set(row.sectionId, top);
      heights.fill(top + height);
      continue;
    }
    let shortest = 0;
    for (let col = 1; col < heights.length; col++) {
      if (heights[col] < heights[shortest]) shortest = col;
    }
    heights[shortest] += height;
  }
  return offsets;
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
