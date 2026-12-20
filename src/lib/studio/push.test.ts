import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n, { init, t as translate } from "i18next";
import { I18nextProvider } from "react-i18next";

import en from "../../locales/en/translation.json" with { type: "json" };
import es from "../../locales/es/translation.json" with { type: "json" };
import ptBR from "../../locales/pt-BR/translation.json" with { type: "json" };
import { device } from "../../../scripts/test/studio-runtime.ts";
import { expoPushToken, storage, Text } from "../../../scripts/test/push-runtime.ts";

const { getPushStatus, syncPushDevice } = await import("./push.ts");
const { getMe } = await import("../../api/studio.ts");
const { default: StudioSettingsScreen } = await import("../../app/studio/(app)/(tabs)/settings.tsx");

const resources = {
  es: { translation: es },
  en: { translation: en },
  "pt-BR": { translation: ptBR },
};
const notices = {
  es: "Verifica tu correo para activar los avisos. Revisa tu bandeja y abre el enlace de confirmación.",
  en: "Verify your email to turn on notifications. Check your inbox and open the confirmation link.",
  "pt-BR": "Confirme seu e-mail para ativar os avisos. Confira sua caixa de entrada e abra o link de confirmação.",
};

for (const [locale, notice] of Object.entries(notices)) {
  test(`Ajustes muestra el aviso de correo sin verificar y lo quita tras registrar el dispositivo (${locale})`, async (t) => {
    storage.clear();
    await init({ lng: locale, fallbackLng: "es", resources });
    let emailVerified = false;
    const registrations: { expoPushToken: string; installationId: string; locale: string }[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === "/api/studio/v1/me") {
        return Response.json({ modules: { app: true } });
      }
      if (path === "/api/studio/v1/notification-preferences") {
        return Response.json({
          preferences: {
            selectionSubmitted: true,
            extraPhotosRequested: true,
            downloadActivity: true,
            galleryActivity: true,
            paymentRecorded: true,
            appointmentReminder: true,
            quietHours: { enabled: false, start: "22:00", end: "08:00", timezone: "UTC" },
          },
          studioTimezone: "UTC",
        });
      }
      assert.equal(path, "/api/studio/v1/devices");
      assert.equal(init.method, "POST");
      registrations.push(JSON.parse(String(init.body)));
      return emailVerified
        ? Response.json({ id: "device", created: true }, { status: 201 })
        : Response.json({ error: "device_email_unverified" }, { status: 403 });
    });

    await getMe(); // La API espera el perfil antes de permitir peticiones de avisos.
    assert.equal(await syncPushDevice(), "email_unverified");
    assert.equal(await getPushStatus(), "email_unverified");
    assert.equal(registrations.length, 1);

    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(createElement(I18nextProvider, { i18n }, createElement(StudioSettingsScreen)));
    });
    t.after(async () => { await act(async () => root.unmount()); });
    const alerts = () => root.root.findAllByProps({ accessibilityRole: "alert" });
    assert.deepEqual(alerts().map((alert) => alert.findByType(Text).props.children), [notice]);

    emailVerified = true;
    assert.equal(await syncPushDevice(), "registered");
    assert.equal(await getPushStatus(), "granted");
    assert.equal(registrations.length, 2);
    for (const registration of registrations) {
      assert.equal(registration.expoPushToken, expoPushToken);
      assert.equal(registration.installationId, "test-installation");
      assert.equal(registration.locale, locale);
    }

    await act(async () => device.appState("active"));
    assert.equal(alerts().length, 0);
    assert.ok(root.root.findAllByType(Text).some((label) => label.props.children === translate("studio.push.on")));
  });
}
