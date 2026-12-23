/**
 * «Guardar en el teléfono» (#207), la parte pura: qué fotos pueden ir a Fotos,
 * con qué nombre de archivo y en qué álbum. Las fotos son las mismas que ya
 * entregó el canje del código; aquí no hay camino nuevo hacia ellas.
 */

/** Formatos que la app de Fotos acepta; el resto (RAW, TIFF…) se salta con un aviso. */
const PHOTO_EXTENSIONS = new Set(["jpg", "jpeg", "heic", "png"]);

function originalExtensionOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return null;
  return name.slice(dot + 1);
}

export function extensionOf(name: string): string | null {
  return originalExtensionOf(name)?.toLowerCase() ?? null;
}

export function isSavableToPhone(name: string): boolean {
  const ext = extensionOf(name);
  return ext !== null && PHOTO_EXTENSIONS.has(ext);
}

/** Separa lo que puede ir a Fotos (`savable`) de los RAW y otros formatos (`skipped`). */
export function splitSavable<T extends { name: string }>(
  items: T[],
): { savable: T[]; skipped: T[] } {
  const savable: T[] = [];
  const skipped: T[] = [];
  for (const item of items) {
    (isSavableToPhone(item.name) ? savable : skipped).push(item);
  }
  return { savable, skipped };
}

/**
 * Caracteres que no van en el nombre de una carpeta de Android (el álbum es
 * una carpeta en Pictures/) ni en un archivo: separadores, comodines y
 * controles.
 */
const UNSAFE_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

function clean(text: string): string {
  return text.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();
}

/** Tope del nombre del álbum; los sistemas de archivos cortan en 255 bytes. */
const ALBUM_MAX = 80;

/** Álbum de respaldo cuando del estudio y la galería no queda nada. */
const ALBUM_FALLBACK = "Nayra";

/**
 * Solo lo que `expo-media-library` (57.0.6) acepta en un álbum de Android:
 * `RelativePath` exige `[\w -]` en ASCII. Se quitan las tildes (Ñandú →
 * Nandu), las rayas pasan a guion y todo lo demás (emojis, paréntesis,
 * puntos, comillas) pasa a espacio.
 */
function albumPart(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[^A-Za-z0-9 _-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s_-]+|[\s_-]+$/g, "");
}

/**
 * «<estudio> - <galería>», en ASCII. Si falta uno de los dos queda solo el
 * otro; sin ninguno, «Nayra». En iOS no se usa: allí no hay álbum.
 */
export function albumName(studio: string, gallery: string): string {
  const name = [albumPart(studio), albumPart(gallery)]
    .filter(Boolean)
    .join(" - ");
  const short =
    name.length > ALBUM_MAX ? albumPart(name.slice(0, ALBUM_MAX)) : name;
  return short || ALBUM_FALLBACK;
}

/**
 * Nombre del archivo temporal: el del canje sin carpetas ni caracteres
 * raros, con su extensión (iOS y Android deducen el tipo por ella). En
 * Android es además el nombre con el que queda en Fotos.
 */
export function localFileName(
  name: string,
  index: number,
  extensionCase: "lowercase" | "original" = "lowercase",
): string {
  const base = clean(name.slice(name.lastIndexOf("/") + 1));
  const ext = originalExtensionOf(base);
  if (!ext) return `foto-${index + 1}`;
  const stem = base.slice(0, base.length - ext.length - 1).trim();
  const extension = extensionCase === "original" ? ext : ext.toLowerCase();
  return `${stem || `foto-${index + 1}`}.${extension}`;
}
