/**
 * Un servidor sin `es-ES` rechaza `POST /devices` con 400: se registra como
 * `es` para que los avisos no se pierdan. En el siguiente arranque se vuelve
 * a mandar `es-ES`. Sin imports para probarlo con `node --test`.
 */
export async function registerWithLocaleFallback<Input extends { locale: string }, Result>(
  register: (input: Input) => Promise<Result>,
  input: Input,
): Promise<Result> {
  try {
    return await register(input);
  } catch (cause) {
    if (input.locale !== "es-ES" || (cause as { status?: number }).status !== 400) throw cause;
    return register({ ...input, locale: "es" });
  }
}
