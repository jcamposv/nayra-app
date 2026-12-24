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
  Object.assign(screen, { me: profile, platform, language, announced: [], opened: [], reloads: 0, checks: 0, signOuts: 0, recheck: async () => true });
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(PlanRequired));
  });
  const nodes = (type: string) => root.root.findAll((node) => String(node.type) === type);
  return {
    texts: () => nodes("Text").map((node) => node.props.children as string),
    buttons: () => nodes("Button"),
    scrolls: () => nodes("ScrollView"),
    update: (next: unknown) => act(async () => {
      screen.me = next;
      root.update(createElement(PlanRequired));
    }),
    close: () => act(async () => root.unmount()),
  };
}

test("explica que la prueba terminó cuando el servidor lo confirma", async () => {
  for (const [language, title, body, button] of [
    ["es", "Tu prueba terminó", "El plan Gratis no incluye la app.", "Comprobar acceso"],
    ["en", "Your trial has ended", "The Free plan doesn't include the app.", "Check access"],
    ["pt-BR", "Seu período de teste terminou", "O plano Grátis não inclui o app.", "Verificar acesso"],
  ]) {
    for (const platform of ["ios", "android"]) {
      const view = await show(me({ appLockReason: "trial_ended" }), platform, language);
      assert.deepEqual(view.texts(), [title, body]);
      // En la app nativa: comprobar y salir, sin enlace a pagar.
      assert.equal(view.buttons().length, 2);
      assert.equal(view.buttons()[0].props.label, button);
      await act(async () => view.buttons()[0].props.onPress());
      assert.equal(screen.checks, 1);
      assert.deepEqual(screen.opened, []);
      assert.equal(view.scrolls().length, 1);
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
    assert.deepEqual(view.texts(), [
      "No puedes usar la app por ahora",
      "Tu plan actual no incluye la app para fotógrafos.",
    ]);
    assert.equal(view.buttons()[0].props.label, "Comprobar acceso");
    await view.close();
  }
});

test("la web conserva el botón a la facturación", async () => {
  const view = await show(me({ appLockReason: "trial_ended" }), "web");
  assert.equal(view.buttons().length, 3);
  assert.equal(view.buttons()[0].props.label, "Mejorar mi plan");
  assert.equal(view.buttons()[1].props.variant, "ghost");
  await act(async () => view.buttons()[0].props.onPress());
  assert.deepEqual(screen.opened, ["https://studio.example.test/billing"]);
  await view.close();
});

test("si al comprobar nada cambió, lo muestra y lo anuncia", async () => {
  for (const [language, text] of [
    ["es", "Aún no tienes acceso."],
    ["en", "You don't have access yet."],
    ["pt-BR", "Você ainda não tem acesso."],
  ]) {
    for (const platform of ["ios", "android"]) {
      const view = await show(me(), platform, language);
      assert.ok(!view.texts().includes(text));
      const answer = Promise.withResolvers<boolean>();
      screen.recheck = () => answer.promise;
      await act(async () => view.buttons()[0].props.onPress());
      assert.equal(view.buttons()[0].props.loading, true);
      assert.ok(!view.texts().includes(text));
      await act(async () => answer.resolve(true));
      assert.equal(view.buttons()[0].props.loading, false);
      assert.ok(view.texts().includes(text));
      assert.deepEqual(screen.announced, platform === "ios" ? [text] : []);
      await view.close();
    }
  }
});

test("si la comprobación no confirma el bloqueo, no dice que sigue sin acceso", async () => {
  const view = await show(me());
  screen.recheck = async () => false;
  await act(async () => view.buttons()[0].props.onPress());
  assert.ok(!view.texts().includes("Aún no tienes acceso."));
  assert.deepEqual(screen.announced, []);
  await view.close();
});

test("en iOS solo anuncia la causa si cambia con la pantalla puesta", async () => {
  const view = await show(me());
  assert.deepEqual(screen.announced, []);
  await view.update(me({ appLockReason: "trial_ended" }));
  assert.deepEqual(screen.announced, ["Tu prueba terminó. El plan Gratis no incluye la app."]);
  await view.close();
});

test("en tableta el contenido no ocupa todo el ancho", async () => {
  const view = await show(me());
  assert.equal(view.scrolls()[0].props.contentContainerStyle[1].maxWidth, 560);
  await view.close();
});

const { LoadError } = await import("../../components/studio/load-error.tsx");

test("la pantalla de error deja reintentar y cerrar sesión", async () => {
  Object.assign(screen, { language: "es", reloads: 0, signOuts: 0 });
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(LoadError)); });
  const only = (type: string) => root.root.findAll((node) => String(node.type) === type);
  assert.equal(only("Button")[0].props.label, "Cerrar sesión");
  await act(async () => {
    only("MessageState")[0].props.onAction();
    only("Button")[0].props.onPress();
  });
  assert.equal(screen.reloads, 1);
  assert.equal(screen.signOuts, 1);
  await act(async () => root.unmount());
});
