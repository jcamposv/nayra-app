/**
 * Reporte de las descargas sueltas de foto (`POST /api/client/v1/downloads/photo`,
 * contrato del backend en nayra#319): la app baja el original directo de R2, así
 * que avisa ella. Parte pura y sin imports, para probarla con `node --test`.
 */

/** Un item de descarga, con el `photoId` aditivo del backend (puede no venir). */
export type ReportablePhoto = { photoId?: string | null };

/**
 * El `photoId` a reportar: el primero que traiga algo, en el orden dado (el
 * enlace vigente manda sobre el guardado al empezar). `null` si el backend
 * todavía no incluye `photoId`: sin él no hay reporte que valga.
 */
export function reportablePhotoId(
  ...items: (ReportablePhoto | null | undefined)[]
): string | null {
  for (const item of items) {
    const photoId = item?.photoId?.trim();
    if (photoId) return photoId;
  }
  return null;
}

/**
 * Reporta en segundo plano: dispara una sola petición, sin esperarla y sin
 * reintentar. Si falla —o el envío lanza al momento— se olvida: la descarga ya
 * quedó en el teléfono y un aviso o un bucle de reintentos no arreglan nada.
 */
export function reportPhotoDownloadInBackground(
  send: (photoId: string) => Promise<unknown>,
  photoId: string | null | undefined,
): void {
  if (!photoId) return;
  try {
    void send(photoId).catch(() => {});
  } catch {
    // Ni siquiera salió: se olvida igual, sin reintentos.
  }
}
