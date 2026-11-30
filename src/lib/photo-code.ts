/**
 * El código de una foto es el nombre que le dio la cámara (`DSC_4521`,
 * `DSC_4521 · 2`, hasta 80 caracteres). Lo que lo distingue está al FINAL:
 * el número y, si dos cámaras repitieron nombre, el " · 2". Si no cabe, se
 * corta por delante.
 *
 * Se recorta aquí y no con `ellipsizeMode="head"`: en la web de Expo ese
 * modo no existe y el navegador corta el final, justo lo que importa. El
 * ancho se estima por grupo de caracteres (un emoji compuesto es uno) y
 * con márgenes que sobreestiman: un latino como una mayúscula ancha
 * (0,75 em) y un emoji o ideograma como 1,4 em. Así el texto siempre cabe
 * y el sistema nunca necesita cortarlo. Sin `Intl.Segmenter`: Hermes no lo
 * trae.
 */

/** Caracteres que no ocupan lugar propio: se pegan al anterior. */
function isExtender(cp: number): boolean {
  return (
    cp === 0x200d || // ZWJ (el siguiente también se pega)
    (cp >= 0xfe00 && cp <= 0xfe0f) || // selectores de variación
    (cp >= 0x1f3fb && cp <= 0x1f3ff) || // tonos de piel
    (cp >= 0x0300 && cp <= 0x036f) || // marcas combinantes
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0020 && cp <= 0xe007f) // etiquetas de banderas
  );
}

const isRegionalIndicator = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;

/** Emoji, ideogramas y formas de ancho completo. */
function isWide(cp: number): boolean {
  return (
    cp >= 0x1f000 ||
    (cp >= 0x2300 && cp <= 0x23ff) ||
    (cp >= 0x2600 && cp <= 0x27bf) ||
    (cp >= 0x2b00 && cp <= 0x2bff) ||
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6)
  );
}

/** Grupos que se ven como un solo carácter, con si son anchos. */
export function photoCodeClusters(code: string): { text: string; wide: boolean }[] {
  const clusters: { text: string; wide: boolean }[] = [];
  let joinNext = false;
  for (const ch of Array.from(code)) {
    const cp = ch.codePointAt(0) ?? 0;
    const last = clusters[clusters.length - 1];
    const pairsFlag =
      last !== undefined &&
      isRegionalIndicator(cp) &&
      Array.from(last.text).length === 1 &&
      isRegionalIndicator(last.text.codePointAt(0) ?? 0);
    if (last && (joinNext || isExtender(cp) || pairsFlag)) {
      last.text += ch;
      last.wide = last.wide || isWide(cp);
    } else {
      clusters.push({ text: ch, wide: isWide(cp) });
    }
    joinNext = cp === 0x200d;
  }
  return clusters;
}

/**
 * El código, cortado por delante si no cabe en `width` px con esa letra.
 * El final (número y " · 2") queda siempre entero mientras quepa el "…" y
 * el sufijo, que en cualquier miniatura sobra.
 */
export function fitPhotoCode(
  code: string,
  width: number,
  fontSize: number,
  letterSpacing: number,
): string {
  const narrow = fontSize * 0.75 + letterSpacing;
  const wide = fontSize * 1.4 + letterSpacing;
  const clusters = photoCodeClusters(code);
  const widthOf = (c: { wide: boolean }) => (c.wide ? wide : narrow);
  const total = clusters.reduce((sum, c) => sum + widthOf(c), 0);
  if (total <= width) return code;

  // Lo que distingue a un homónimo va siempre, aunque no "quepa".
  const suffix = /( · \d+)$/.exec(code)?.[1] ?? "";
  const suffixClusters = photoCodeClusters(suffix).length;
  let room = width - narrow; // el "…"
  let start = clusters.length;
  while (start > 0) {
    const next = clusters[start - 1];
    const mandatory = clusters.length - start < suffixClusters;
    if (!mandatory && widthOf(next) > room) break;
    room -= widthOf(next);
    start--;
  }
  return `…${clusters.slice(start).map((c) => c.text).join("")}`;
}

/**
 * Separa el " · N" que la base agrega a un nombre repetido. Se dibuja aparte
 * y sin recortar: lo que distinga a la foto no puede depender de cuánto
 * mida cada glifo en cada fuente.
 */
export function splitPhotoCode(code: string): { base: string; suffix: string } {
  const match = /^(.*?)( · \d+)$/.exec(code);
  return match ? { base: match[1], suffix: match[2] } : { base: code, suffix: "" };
}
