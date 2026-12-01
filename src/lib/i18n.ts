import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "@/locales/en/translation.json";
import es from "@/locales/es/translation.json";
import ptBR from "@/locales/pt-BR/translation.json";

/**
 * Mismas convenciones que la web: `es` es la fuente de verdad y `pt-BR` y
 * `en` se mantienen en paridad de claves. Un idioma nuevo es una carpeta
 * nueva.
 */
const resources = {
  es: { translation: es },
  "pt-BR": { translation: ptBR },
  en: { translation: en },
} as const;

/**
 * Cualquier variante de portugués cae en pt-BR y de inglés en `en`; el
 * resto, en español. Es también el `locale` que se manda en `POST /devices`
 * para que los avisos lleguen en el mismo idioma.
 */
function deviceLanguage(): keyof typeof resources {
  const tag = (getLocales()[0]?.languageTag ?? "es").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  if (tag.startsWith("en")) return "en";
  return "es";
}

void i18n.use(initReactI18next).init({
  resources,
  lng: deviceLanguage(),
  fallbackLng: "es",
  interpolation: { escapeValue: false },
});

export default i18n;
