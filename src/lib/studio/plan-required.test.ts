import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { screen } from "../../../scripts/test/plan-runtime.ts";

const { PlanRequired } = await import("../../components/studio/plan-required.tsx");

/** `/me` de una cuenta sin la app; `plan` añade lo que mande el servidor. */
const me = (plan: object = {}, app = false) => ({
  plan: { id: "free", paying: false, upgradeUrl: "https://studio.example.test/billing", ...plan },
  modules: { app },
});

async function show(profile: unknown, platform = "ios", language = "es") {
  Object.assign(screen, { me: profile, platform, language, announced: [], opened: [], reloads: 0 });
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(PlanRequired));
  });
  const nodes = (type: string) => root.root.findAll((node) => String(node.type) === type);
  return {
    texts: nodes("Text").map((node) => node.props.children as string),
    buttons: nodes("Button"),
    scrolls: nodes("ScrollView").length,
    close: () => act(async () => root.unmount()),
  };
}

test("explica que la prueba terminó cuando el servidor lo confirma", async () => {
  for (const [language, title, body, button] of [
    ["es", "Tu prueba terminó", "El plan Gratis no incluye la app.", "Comprobar acceso"],
    ["en", "Your trial ended", "The Free plan doesn't include the app.", "Check access"],
    ["pt-BR", "Seu teste terminou", "O plano Grátis não inclui o app.", "Verificar acesso"],
  ]) {
    for (const platform of ["ios", "android"]) {
      const view = await show(me({ appLockReason: "trial_ended" }), platform, language);
      assert.deepEqual(view.texts, [title, body]);
      // En la app nativa: comprobar y salir, sin enlace a pagar.
      assert.equal(view.buttons.length, 2);
      assert.equal(view.buttons[0].props.label, button);
      await act(async () => view.buttons[0].props.onPress());
      assert.equal(screen.reloads, 1);
      assert.deepEqual(screen.opened, []);
      assert.deepEqual(screen.announced, platform === "ios" ? [`${title}. ${body}`] : []);
      assert.equal(view.scrolls, 1);
      await view.close();
    }
  }
});

test("sin causa del servidor, o con una desconocida, no la supone", async () => {
  const profiles = [
    null,
    me(), // el servidor actual
    me({ appLockReason: null }),
    me({ appLockReason: "algo_nuevo" }),
    me({ appLockReason: "trial_ended" }, true), // un `plan_required` antes del `/me` nuevo
  ];
  for (const profile of profiles) {
    const view = await show(profile);
    assert.deepEqual(view.texts, [
      "No puedes usar la app por ahora",
      "Tu plan actual no incluye la app para fotógrafos.",
    ]);
    assert.equal(view.buttons[0].props.label, "Comprobar acceso");
    await view.close();
  }
});

test("la web conserva el botón a la facturación", async () => {
  const view = await show(me({ appLockReason: "trial_ended" }), "web");
  assert.equal(view.buttons.length, 3);
  assert.equal(view.buttons[0].props.label, "Mejorar mi plan");
  assert.equal(view.buttons[1].props.variant, "ghost");
  await act(async () => view.buttons[0].props.onPress());
  assert.deepEqual(screen.opened, ["https://studio.example.test/billing"]);
  await view.close();
});
