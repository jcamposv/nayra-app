import type { Appointment, AppointmentType } from "@/api/studio";

/**
 * La API no tiene `GET /appointments/:id`: la agenda deja aquí la cita que se
 * toca para que el formulario de edición la reciba completa.
 */
const cache = new Map<string, Appointment>();
let types: AppointmentType[] = [];

export function rememberAppointment(appointment: Appointment): void {
  cache.set(appointment.id, appointment);
}

export function recallAppointment(id: string): Appointment | null {
  return cache.get(id) ?? null;
}

export function rememberTypes(next: AppointmentType[]): void {
  types = next;
}

export function recallTypes(): AppointmentType[] {
  return types;
}
