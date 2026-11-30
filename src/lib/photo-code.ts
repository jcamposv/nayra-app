/**
 * El código de una foto es el nombre que le dio la cámara (`DSC_4521`,
 * `DSC_4521 · 2`, hasta 80 caracteres). Lo que lo distingue está al FINAL:
 * el número y, si dos cámaras repitieron nombre, el " · 2". Si no cabe, se
 * corta por delante.
 *
 * Se recorta aquí y no con `ellipsizeMode="head"`: en la web de Expo ese
 * modo no existe y el navegador corta el final, justo lo que importa.
 */
export function fitPhotoCode(code: string, maxChars: number): string {
  const chars = Array.from(code);
  const max = Math.max(4, Math.floor(maxChars));
  if (chars.length <= max) return code;
  return `…${chars.slice(-(max - 1)).join("")}`;
}

/**
 * Caracteres que caben con seguridad en `width` px para una letra de
 * `fontSize` px con `letterSpacing`: cuenta cada carácter tan ancho como
 * una mayúscula ancha (~0,75 em) para que el texto nunca necesite que el
 * sistema lo corte (y corte el final).
 */
export function codeCharsFor(width: number, fontSize: number, letterSpacing: number): number {
  return Math.floor(width / (fontSize * 0.75 + letterSpacing));
}
