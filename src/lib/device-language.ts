/**
 * Idioma de la app según el dispositivo. Sin imports para probarlo con
 * `node --test`.
 */

export type AppLanguage = "es" | "es-ES" | "pt-BR" | "en";

/**
 * Cualquier variante de portugués cae en pt-BR y de inglés en `en`; el resto,
 * en español: el de España si el dispositivo está en la región ES o pide
 * `es-ES`.
 */
export function deviceLanguage(
  locale: { languageTag?: string; regionCode?: string | null } | undefined,
): AppLanguage {
  const tag = (locale?.languageTag ?? "es").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  if (tag.startsWith("en")) return "en";
  return locale?.regionCode === "ES" || tag.startsWith("es-es") ? "es-ES" : "es";
}
