/**
 * Si la ruta actual lleva bloqueo de capturas. La galería del cliente puede
 * quedar montada debajo del modo fotógrafo; el estudio nunca bloquea. Sin
 * imports para probarlo con `node --test`.
 */
export function captureProtectedAt(pathname: string): boolean {
  return !(pathname === "/studio" || pathname.startsWith("/studio/"));
}
