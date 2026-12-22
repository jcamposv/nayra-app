export function warnPhotoDelivery(operation: string, cause: unknown): void {
  const name = cause instanceof Error ? cause.name : typeof cause;
  // Only emit an error identifier. Native error messages can include signed URLs.
  console.warn(operation, /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(name) ? name : "Error");
}
