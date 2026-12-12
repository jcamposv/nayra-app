import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { deviceLanguage } from "@/lib/device-language";
import en from "@/locales/en/translation.json";
import es from "@/locales/es/translation.json";
import esES from "@/locales/es-ES/translation.json";
import ptBR from "@/locales/pt-BR/translation.json";

/**
 * Mismas convenciones que la web: `es` es la fuente de verdad y `pt-BR` y
 * `en` se mantienen en paridad de claves. Un idioma nuevo es una carpeta
 * nueva. `es-ES` es una capa sobre `es`: solo trae las claves que cambian.
 */
const resources = {
  es: { translation: es },
  "es-ES": { translation: esES },
  "pt-BR": { translation: ptBR },
  en: { translation: en },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  // También es el `locale` de `POST /devices`, para los avisos.
  lng: deviceLanguage(getLocales()[0]),
  fallbackLng: "es",
  interpolation: { escapeValue: false },
});

export default i18n;
