/**
 * Edición de citas. Con el backend que acepta `PATCH` parcial (nayra #74),
 * solo se mandan los campos que cambiaron: así la app no borra lo que no
 * muestra o no conoce, y `null` vacía un campo a propósito. Sin imports para
 * probarlo con `node --test`.
 */

export type AppointmentFields = {
  title: string;
  startsAt: string;
  endsAt: string;
  typeId: string | null;
  clientName: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  location: string | null;
  mapsUrl: string | null;
  notes: string | null;
  priceCents: number | null;
};

const INSTANTS = new Set<keyof AppointmentFields>(["startsAt", "endsAt"]);

function same(key: keyof AppointmentFields, a: unknown, b: unknown): boolean {
  // El servidor puede escribir el mismo instante con otro formato
  // (`+00:00` en vez de `.000Z`).
  if (INSTANTS.has(key) && typeof a === "string" && typeof b === "string") {
    return Date.parse(a) === Date.parse(b);
  }
  return a === b;
}

/** Solo los campos que cambiaron; los que se vaciaron van como `null`. */
export function appointmentPatch(
  before: AppointmentFields,
  after: Partial<AppointmentFields>,
): Partial<AppointmentFields> {
  const patch: Partial<AppointmentFields> = {};
  for (const key of Object.keys(after) as (keyof AppointmentFields)[]) {
    if (!same(key, before[key], after[key])) {
      (patch as Record<string, unknown>)[key] = after[key];
    }
  }
  return patch;
}

/** Cambia la fecha u hora: el aviso al cliente necesita `whenLabel`. */
export function movesAppointment(patch: Partial<AppointmentFields>): boolean {
  return "startsAt" in patch || "endsAt" in patch;
}

/**
 * El backend con edición parcial devuelve `mapsUrl` en `GET /appointments`.
 * Si no lo trae, es el anterior: su `PUT` reemplaza la cita entera y hay que
 * mandarla completa.
 */
export function supportsPartialEdit(appointment: object): boolean {
  return Object.prototype.hasOwnProperty.call(appointment, "mapsUrl");
}

/** Texto del formulario → valor del campo: vacío es `null`. */
export function optionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}
