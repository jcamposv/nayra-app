/** Conserva las peticiones más recientes para que un desplazamiento largo cargue su destino. */
export function queueThumbnailIds(pending: Set<string>, ids: readonly string[], limit: number): void {
  for (const id of ids) {
    pending.delete(id);
    pending.add(id);
  }
  for (const id of pending) {
    if (pending.size <= limit) break;
    pending.delete(id);
  }
}
