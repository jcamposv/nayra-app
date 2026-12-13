/**
 * A dónde lleva tocar un aviso. Los avisos solo traen ids (`data.kind` y
 * compañía, ver CONTRACT.md del backend); el texto lo pone Expo y aquí solo
 * se decide la pantalla. Sin imports para probarlo con `node --test`.
 */

export type NotificationData = {
  kind?: unknown;
  galleryId?: unknown;
  codeId?: unknown;
  paymentId?: unknown;
  appointmentId?: unknown;
  date?: unknown;
};

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && /^[A-Za-z0-9-]+$/.test(value);

const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Ruta de Expo Router; `/studio` cuando no se reconoce el aviso. */
export function routeForNotification(data: NotificationData | null | undefined): string {
  if (!data) return "/studio";
  const gallery = isId(data.galleryId) ? data.galleryId : null;

  switch (data.kind) {
    case "selection_submitted":
    case "extra_photos_requested":
      return gallery ? `/studio/gallery/${gallery}/selection` : "/studio";
    case "download_code_redeemed":
      return gallery ? `/studio/gallery/${gallery}/codes` : "/studio";
    // «Abrieron tu galería» / «descargaron la galería completa»: el detalle de
    // la galería es donde vive su actividad en la app, así que ahí aterriza.
    // (El texto del aviso lo pone el servidor en el idioma del teléfono.)
    case "gallery_opened":
    case "gallery_downloaded":
      return gallery ? `/studio/gallery/${gallery}` : "/studio";
    case "payment_recorded":
      if (gallery) return `/studio/gallery/${gallery}`;
      return isId(data.appointmentId) ? "/studio/agenda" : "/studio";
    case "appointment_reminder":
      return isDate(data.date)
        ? `/studio/agenda?date=${data.date}&view=day`
        : "/studio/agenda";
    default:
      return gallery ? `/studio/gallery/${gallery}` : "/studio";
  }
}
