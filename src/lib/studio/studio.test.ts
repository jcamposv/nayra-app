import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { captureProtectedAt } from "../protection-route.ts";
import {
  appointmentPatch,
  movesAppointment,
  optionalText,
  supportsPartialEdit,
} from "./appointment-patch.ts";
import { createChunkedStorage, CHUNK_SIZE, safeKey } from "./chunked-storage.ts";
import { errorMessageKey, isDeviceEmailUnverifiedError, retryDelayMs } from "./errors.ts";
import { centsToInput, parseAmountToCents } from "./money.ts";
import { routeForNotification } from "./notification-route.ts";
import { allowedWithoutApp, appIncluded, canLinkToBilling } from "./plan.ts";
import {
  addDays,
  addMonths,
  dateKeyInZone,
  daysForView,
  formatMinutes,
  minutesInZone,
  monthGrid,
  parseHHMM,
  rangeForDays,
  startOfWeek,
  zonedTimeToUtc,
} from "./tz.ts";

describe("tz", () => {
  it("convierte la hora del estudio a UTC", () => {
    // Ciudad de México no tiene horario de verano desde 2022: UTC-6.
    assert.equal(
      zonedTimeToUtc("2026-12-01", 9 * 60, "America/Mexico_City").toISOString(),
      "2026-12-01T15:00:00.000Z",
    );
    assert.equal(
      zonedTimeToUtc("2026-07-01", 0, "America/Sao_Paulo").toISOString(),
      "2026-07-01T03:00:00.000Z",
    );
  });

  it("respeta el cambio de horario", () => {
    // Nueva York: 8 de marzo de 2026 pasa a UTC-4.
    assert.equal(
      zonedTimeToUtc("2026-03-08", 12 * 60, "America/New_York").toISOString(),
      "2026-03-08T16:00:00.000Z",
    );
    assert.equal(
      zonedTimeToUtc("2026-03-07", 12 * 60, "America/New_York").toISOString(),
      "2026-03-07T17:00:00.000Z",
    );
  });

  it("lee el día y la hora en la zona", () => {
    const instant = new Date("2026-12-02T03:30:00Z");
    assert.equal(dateKeyInZone(instant, "America/Mexico_City"), "2026-12-01");
    assert.equal(minutesInZone(instant, "America/Mexico_City"), 21 * 60 + 30);
    assert.equal(dateKeyInZone(instant, "UTC"), "2026-12-02");
  });

  it("calcula semanas y meses", () => {
    assert.equal(startOfWeek("2026-12-03"), "2026-11-30"); // jueves → lunes
    assert.equal(startOfWeek("2026-12-06"), "2026-11-30"); // domingo → lunes anterior
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    const grid = monthGrid("2026-12-15");
    assert.equal(grid.length, 42);
    assert.equal(grid[0], "2026-11-30");
    assert.deepEqual(daysForView("week", "2026-12-03"), [
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });

  it("arma el rango de la consulta en la zona del estudio", () => {
    assert.deepEqual(rangeForDays(["2026-12-01"], "America/Mexico_City"), {
      from: "2026-12-01T06:00:00.000Z",
      to: "2026-12-02T05:59:59.999Z",
    });
  });

  it("formatea y lee horas", () => {
    assert.equal(formatMinutes(570), "09:30");
    assert.equal(parseHHMM("22:00"), 1320);
    assert.equal(parseHHMM("24:00"), null);
    assert.equal(parseHHMM("9:00"), null);
  });
});

describe("routeForNotification", () => {
  const gallery = "0b6f3c1e-1111-4a2b-9c3d-123456789abc";

  it("lleva a la pantalla de cada aviso", () => {
    assert.equal(
      routeForNotification({ kind: "selection_submitted", galleryId: gallery }),
      `/studio/gallery/${gallery}/selection`,
    );
    assert.equal(
      routeForNotification({ kind: "extra_photos_requested", galleryId: gallery }),
      `/studio/gallery/${gallery}/selection`,
    );
    assert.equal(
      routeForNotification({ kind: "download_code_redeemed", galleryId: gallery, codeId: "x" }),
      `/studio/gallery/${gallery}/codes`,
    );
    assert.equal(
      routeForNotification({ kind: "payment_recorded", paymentId: "p", galleryId: gallery }),
      `/studio/gallery/${gallery}`,
    );
    assert.equal(
      routeForNotification({ kind: "payment_recorded", paymentId: "p", appointmentId: "a" }),
      "/studio/agenda",
    );
    assert.equal(
      routeForNotification({ kind: "appointment_reminder", appointmentId: "a", date: "2026-12-02" }),
      "/studio/agenda?date=2026-12-02&view=day",
    );
    // Apertura y descarga completa: aterrizan en la galería, donde la app
    // muestra su actividad.
    assert.equal(
      routeForNotification({ kind: "gallery_opened", galleryId: gallery }),
      `/studio/gallery/${gallery}`,
    );
    assert.equal(
      routeForNotification({ kind: "gallery_downloaded", galleryId: gallery }),
      `/studio/gallery/${gallery}`,
    );
  });

  it("no confía en ids raros ni en avisos desconocidos", () => {
    assert.equal(routeForNotification(null), "/studio");
    assert.equal(routeForNotification({ kind: "nuevo_aviso" }), "/studio");
    assert.equal(
      routeForNotification({ kind: "selection_submitted", galleryId: "../../x" }),
      "/studio",
    );
    assert.equal(
      routeForNotification({ kind: "appointment_reminder", date: "mañana" }),
      "/studio/agenda",
    );
    assert.equal(routeForNotification({ kind: "gallery_opened" }), "/studio");
    assert.equal(
      routeForNotification({ kind: "gallery_downloaded", galleryId: "../../x" }),
      "/studio",
    );
  });
});

describe("createChunkedStorage", () => {
  function memoryBackend() {
    const map = new Map<string, string>();
    return {
      map,
      backend: {
        getItem: async (key: string) => map.get(key) ?? null,
        setItem: async (key: string, value: string) => {
          map.set(key, value);
        },
        deleteItem: async (key: string) => {
          map.delete(key);
        },
      },
    };
  }

  it("guarda y lee valores grandes en trozos", async () => {
    const { map, backend } = memoryBackend();
    const storage = createChunkedStorage(backend);
    const value = "x".repeat(CHUNK_SIZE * 3 + 10);
    await storage.setItem("sb-abc-auth-token", value);
    assert.equal(await storage.getItem("sb-abc-auth-token"), value);
    assert.equal(map.get("sb-abc-auth-token.n"), "4");
  });

  it("limpia los trozos sobrantes y al borrar", async () => {
    const { map, backend } = memoryBackend();
    const storage = createChunkedStorage(backend);
    await storage.setItem("k", "y".repeat(CHUNK_SIZE * 3));
    await storage.setItem("k", "corto");
    assert.equal(await storage.getItem("k"), "corto");
    assert.equal(map.size, 2);
    await storage.removeItem("k");
    assert.equal(map.size, 0);
    assert.equal(await storage.getItem("k"), null);
  });

  it("descarta una sesión con trozos perdidos", async () => {
    const { map, backend } = memoryBackend();
    const storage = createChunkedStorage(backend);
    await storage.setItem("k", "z".repeat(CHUNK_SIZE * 2));
    map.delete("k.1");
    assert.equal(await storage.getItem("k"), null);
  });

  it("deja las claves en el alfabeto de SecureStore", () => {
    assert.equal(safeKey("sb:abc/auth token"), "sb_abc_auth_token");
  });
});

describe("errores", () => {
  it("traduce códigos y motivos de 409", () => {
    assert.equal(errorMessageKey("conflict", "needs_selection"), "studio.errors.conflict.needsSelection");
    assert.equal(errorMessageKey("conflict", "otro"), "studio.errors.conflict.generic");
    assert.equal(errorMessageKey("module_disabled"), "studio.errors.moduleDisabled");
    assert.equal(errorMessageKey("plan_required"), "studio.plan.body");
    assert.equal(errorMessageKey("algo_nuevo"), "errors.generic");
  });

  it("acota la espera del 429", () => {
    assert.equal(retryDelayMs(null), 2000);
    assert.equal(retryDelayMs("3"), 3000);
    assert.equal(retryDelayMs("120"), 10_000);
    assert.equal(retryDelayMs("0"), 1000);
  });

  it("mapea solo el 403 device_email_unverified del registro de avisos", () => {
    assert.equal(isDeviceEmailUnverifiedError({ status: 403, code: "device_email_unverified" }), true);
    assert.equal(isDeviceEmailUnverifiedError({ status: 401, code: "device_email_unverified" }), false);
    assert.equal(isDeviceEmailUnverifiedError({ status: 403, code: "email_unverified" }), false);
  });
});

describe("plan", () => {
  it("cierra la app solo con modules.app === false", () => {
    assert.equal(appIncluded({ modules: { app: false } }), false);
    assert.equal(appIncluded({ modules: { app: true } }), true);
    // Servidor anterior a la regla: sin el campo, la app sigue abierta.
    assert.equal(appIncluded({ modules: {} }), true);
  });

  it("sin la app, solo deja pedir el perfil y soltar el token de push", () => {
    assert.equal(allowedWithoutApp("/me", "GET"), true);
    assert.equal(allowedWithoutApp("/devices", "DELETE"), true);
    assert.equal(allowedWithoutApp("/devices", "POST"), false);
    assert.equal(allowedWithoutApp("/galleries", "GET"), false);
    assert.equal(allowedWithoutApp("/notification-preferences", "PUT"), false);
  });

  it("enlaza a la facturación solo en la web", () => {
    assert.equal(canLinkToBilling("web"), true);
    assert.equal(canLinkToBilling("ios"), false);
    assert.equal(canLinkToBilling("android"), false);
  });

  it("los textos nativos del plan no dan precios ni direcciones, ni invitan a pagar", () => {
    const read = (locale: string): Record<string, string> => {
      const url = new URL(`../../locales/${locale}/translation.json`, import.meta.url);
      return JSON.parse(readFileSync(url, "utf8")).studio.plan ?? {};
    };
    const price = /[$€£¢₡]|\d\s*(?:USD|EUR|CRC|BRL)|\/\s*(?:mes|m[eê]s|month)|(?<!\p{L})(?:preci|pre[cç]o|price)/iu;
    const address = /https?:|www\.|\.(?:app|com|io|net|cr)(?!\p{L})/iu;
    const invitation = /(?<!\p{L})(?:mejor|upgrad|melhor|assin|suscr|subscri|compra|cómpra|buy|purchas|pag[aáu]|pay|contrat|visit|web)/iu;
    const others = [
      // Monedas en palabra, el código antes del número y el precio por periodo.
      /(?<!\p{L})(?:d[oó]lar|dollar|euro|reais|col[oó]n|colones)/iu,
      /(?<!\p{L})(?:USD|EUR|CRC|BRL)\s*\d/iu,
      /\d\s*\/\s*\p{L}/u,
      // Cualquier dominio.
      /\p{L}\.\p{L}{2,}/u,
      /(?<!\p{L})(?:actualiz|cambi[ae] (?:de|tu) plan|elig|hazte|go pro|sitio|site|website|portal)/iu,
    ];
    const planName = /(?<!\p{L})(?:Gratis|Grátis|Free|Starter|Esencial|Essencial|Estudio|Estúdio|Negocio|Negócio|carrete|Costa Rica)(?!\p{L})/iu;
    // La única mención permitida: la prueba terminada, con la causa confirmada
    // por el servidor, y solo con este texto exacto.
    const namesPlan: Record<string, string> = {
      es: "El plan Gratis no incluye la app.",
      "es-ES": "El plan Gratis no incluye la app.",
      en: "The Free plan doesn't include the app.",
      "pt-BR": "O plano Grátis não inclui o app.",
    };

    const base = read("es");
    const layers = { es: base, "es-ES": { ...base, ...read("es-ES") }, en: read("en"), "pt-BR": read("pt-BR") };
    for (const [locale, plan] of Object.entries(layers)) {
      assert.deepEqual(Object.keys(plan).sort(), Object.keys(base).sort(), locale);
      for (const [key, value] of Object.entries(plan)) {
        const where = `${locale} ${key}: ${value}`;
        assert.ok(value.trim().length > 0, where);
        // `upgrade` es el botón a la facturación: solo se pinta en la web.
        if (key === "upgrade") continue;
        assert.doesNotMatch(value, price, where);
        assert.doesNotMatch(value, address, where);
        assert.doesNotMatch(value, invitation, where);
        for (const other of others) assert.doesNotMatch(value, other, where);
        if (key !== "trialEndedBody" || value !== namesPlan[locale]) {
          assert.doesNotMatch(value, planName, where);
        }
      }
    }
  });

  it("el interruptor de actividad de la galería tiene textos en los tres idiomas", () => {
    for (const locale of ["es", "en", "pt-BR"]) {
      const url = new URL(`../../locales/${locale}/translation.json`, import.meta.url);
      const settings = JSON.parse(readFileSync(url, "utf8")).studio.settings as {
        kinds: Record<string, string>;
        kindHints: Record<string, string>;
      };
      assert.ok(settings.kinds.galleryActivity?.trim().length > 0, locale);
      assert.ok(settings.kindHints.galleryActivity?.trim().length > 0, locale);
    }
  });
});

describe("montos", () => {
  it("lee montos con distintos separadores", () => {
    assert.deepEqual(parseAmountToCents("", "USD"), { ok: true, cents: null });
    assert.deepEqual(parseAmountToCents("1500", "USD"), { ok: true, cents: 150_000 });
    assert.deepEqual(parseAmountToCents("1,500.50", "USD"), { ok: true, cents: 150_050 });
    assert.deepEqual(parseAmountToCents("1.500,50", "USD"), { ok: true, cents: 150_050 });
    assert.deepEqual(parseAmountToCents("1500,5", "USD"), { ok: true, cents: 150_050 });
    assert.deepEqual(parseAmountToCents("1.500", "USD"), { ok: true, cents: 150_000 });
    assert.deepEqual(parseAmountToCents("abc", "USD"), { ok: false, error: "amount" });
  });

  it("vuelve a texto editable", () => {
    assert.equal(centsToInput(150_000, "USD"), "1500");
    assert.equal(centsToInput(150_050, "USD"), "1500.50");
    assert.equal(centsToInput(150_050, "USD", "es-ES"), "1500,50");
    assert.equal(centsToInput(null, "USD"), "");
  });
});

describe("edición parcial de citas", () => {
  const before = {
    title: "Boda Ana",
    startsAt: "2026-12-05T16:00:00+00:00",
    endsAt: "2026-12-05T18:00:00+00:00",
    typeId: "t1",
    clientName: "Ana",
    clientEmail: null,
    clientPhone: "+52 55",
    location: "Jardín",
    mapsUrl: "https://maps.app.goo.gl/x",
    notes: null,
    priceCents: 150_000,
  };

  it("manda solo lo que cambió y null para lo vaciado", () => {
    const patch = appointmentPatch(before, {
      ...before,
      startsAt: "2026-12-05T16:00:00.000Z",
      title: "Boda Ana y Luis",
      location: optionalText("  "),
    });
    assert.deepEqual(patch, { title: "Boda Ana y Luis", location: null });
    assert.equal(movesAppointment(patch), false);
  });

  it("detecta que se movió la cita", () => {
    const patch = appointmentPatch(before, { ...before, endsAt: "2026-12-05T19:00:00.000Z" });
    assert.deepEqual(patch, { endsAt: "2026-12-05T19:00:00.000Z" });
    assert.equal(movesAppointment(patch), true);
  });

  it("no toca campos que el formulario no manda", () => {
    const { priceCents: _omit, ...withoutPrice } = before;
    assert.deepEqual(appointmentPatch(before, withoutPrice), {});
  });

  it("reconoce el backend con edición parcial por mapsUrl", () => {
    assert.equal(supportsPartialEdit({ id: "a", mapsUrl: null }), true);
    assert.equal(supportsPartialEdit({ id: "a" }), false);
  });
});

describe("captureProtectedAt", () => {
  it("bloquea en el cliente y nunca en el estudio", () => {
    assert.equal(captureProtectedAt("/gallery"), true);
    assert.equal(captureProtectedAt("/gallery/abc"), true);
    assert.equal(captureProtectedAt("/access"), true);
    assert.equal(captureProtectedAt("/studio"), false);
    assert.equal(captureProtectedAt("/studio/login"), false);
    assert.equal(captureProtectedAt("/studio/gallery/x/selection"), false);
    assert.equal(captureProtectedAt("/studios"), true);
  });
});
