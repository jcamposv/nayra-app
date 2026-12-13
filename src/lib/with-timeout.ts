/**
 * Tope de tiempo para trabajo best-effort: si la promesa no llega en `ms`,
 * resuelve el valor de reserva y el trabajo sigue por su cuenta en segundo
 * plano (nadie lo espera ni lo reintenta). Si llega a tiempo, manda su valor;
 * si rechaza a tiempo, el rechazo se propaga igual.
 */
export function withinTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}
