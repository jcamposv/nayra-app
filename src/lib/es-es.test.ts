import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createInstance } from "i18next";

import { deviceLanguage } from "./device-language.ts";
import { registerWithLocaleFallback } from "./studio/device-locale.ts";

type Tree = { [key: string]: string | Tree };

const read = (path: string): Tree =>
  JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  return new Map(
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === "string"
        ? [[`${prefix}${key}`, value] as const]
        : [...flatten(value, `${prefix}${key}.`)],
    ),
  );
}

const marks = (text: string) => (text.match(/\{\{\w+\}\}|<\/?b>/g) ?? []).sort();

describe("capa es-ES", () => {
  for (const [name, base, layer] of [
    ["textos de la app", "src/locales/es/translation.json", "src/locales/es-ES/translation.json"],
    ["textos nativos", "native-locales/es.json", "native-locales/es-ES.json"],
  ]) {
    it(`${name}: cada clave existe en es, cambia y conserva sus variables`, () => {
      const es = flatten(read(base));
      for (const [key, value] of flatten(read(layer))) {
        const original = es.get(key);
        assert.ok(original !== undefined, `${key} no existe en es`);
        assert.notEqual(value, original, `${key} es igual que en es`);
        assert.deepEqual(marks(value), marks(original), key);
      }
    });
  }

  it("cae a es clave por clave", async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: "es-ES",
      fallbackLng: "es",
      resources: {
        es: { translation: read("src/locales/es/translation.json") },
        "es-ES": { translation: read("src/locales/es-ES/translation.json") },
      },
    });
    assert.equal(i18n.t("access.title"), "Introduce tu código");
    assert.equal(i18n.t("access.submit"), "Abrir mi galería");
    assert.equal(i18n.t("download.save.all", { count: 2 }), "Guardar en el móvil (2 fotos)");
    assert.equal(i18n.t("studio.plan.title"), "No puedes usar la app por ahora");
    assert.equal(i18n.t("studio.plan.trialEndedTitle"), "Tu prueba ha terminado");
    assert.equal(i18n.t("studio.plan.trialEndedBody"), "El plan Gratis no incluye la app.");
    assert.equal(i18n.t("studio.plan.body"), "Tu plan actual no incluye la app para fotógrafos.");
    // El interruptor de actividad: la etiqueta cae a es y la pista es-ES manda.
    assert.equal(
      i18n.t("studio.settings.kinds.galleryActivity"),
      "Actividad de la galería",
    );
    assert.equal(
      i18n.t("studio.settings.kindHints.galleryActivity"),
      "Cuando un cliente abre la galería por primera vez o descarga todas las fotos.",
    );
  });
});

describe("idioma del dispositivo", () => {
  it("usa es-ES en la región ES o con el tag es-ES", () => {
    assert.equal(deviceLanguage({ languageTag: "es-ES", regionCode: "ES" }), "es-ES");
    assert.equal(deviceLanguage({ languageTag: "es-ES", regionCode: "MX" }), "es-ES");
    assert.equal(deviceLanguage({ languageTag: "es-US", regionCode: "ES" }), "es-ES");
    assert.equal(deviceLanguage({ languageTag: "ca-ES", regionCode: "ES" }), "es-ES");
  });

  it("deja el resto como antes", () => {
    assert.equal(deviceLanguage({ languageTag: "es-MX", regionCode: "MX" }), "es");
    assert.equal(deviceLanguage({ languageTag: "pt-PT", regionCode: "ES" }), "pt-BR");
    assert.equal(deviceLanguage({ languageTag: "en-GB", regionCode: "ES" }), "en");
    assert.equal(deviceLanguage({ languageTag: "fr-FR", regionCode: null }), "es");
    assert.equal(deviceLanguage(undefined), "es");
  });
});

describe("registro de push", () => {
  const server = (accepted: string[], status = 400) => {
    const sent: string[] = [];
    const register = async ({ locale }: { locale: string }) => {
      sent.push(locale);
      if (!accepted.includes(locale)) throw Object.assign(new Error("rejected"), { status });
      return locale;
    };
    return { sent, register };
  };

  it("manda es-ES si el servidor lo acepta", async () => {
    const { sent, register } = server(["es-ES"]);
    await registerWithLocaleFallback(register, { locale: "es-ES" });
    assert.deepEqual(sent, ["es-ES"]);
  });

  it("repite con es si el servidor rechaza es-ES", async () => {
    const { sent, register } = server(["es"]);
    assert.equal(await registerWithLocaleFallback(register, { locale: "es-ES" }), "es");
    assert.deepEqual(sent, ["es-ES", "es"]);
  });

  it("no tapa otros errores", async () => {
    const down = server([], 500);
    await assert.rejects(registerWithLocaleFallback(down.register, { locale: "es-ES" }));
    assert.deepEqual(down.sent, ["es-ES"]);

    const other = server([]);
    await assert.rejects(registerWithLocaleFallback(other.register, { locale: "en" }));
    assert.deepEqual(other.sent, ["en"]);
  });
});
