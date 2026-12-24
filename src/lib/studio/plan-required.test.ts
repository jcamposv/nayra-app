import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { screen } from "../../../scripts/test/plan-runtime.ts";

const spanish = JSON.parse(readFileSync(new URL("../../locales/es/translation.json", import.meta.url), "utf8"));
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
      // Solo este botón topa la letra: su palabra larga no cabe entera.
      assert.deepEqual(view.buttons().map((node) => node.props.maxFontSizeMultiplier), [2.5, undefined]);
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

      // Otra vez: el aviso se va mientras carga y se vuelve a decir.
      const again = Promise.withResolvers<boolean>();
      screen.recheck = () => again.promise;
      await act(async () => view.buttons()[0].props.onPress());
      assert.ok(!view.texts().includes(text));
      await act(async () => again.resolve(true));
      assert.ok(view.texts().includes(text));
      assert.deepEqual(screen.announced, platform === "ios" ? [text, text] : []);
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

test("si la causa cambia al comprobar, anuncia solo la nueva", async () => {
  const view = await show(me());
  screen.recheck = async () => {
    screen.me = me({ appLockReason: "trial_ended" });
    return true;
  };
  await act(async () => view.buttons()[0].props.onPress());
  assert.deepEqual(screen.announced, ["Tu prueba terminó. El plan Gratis no incluye la app."]);
  assert.ok(!view.texts().includes("Aún no tienes acceso."));
  await view.close();
});

test("en tableta el contenido no ocupa todo el ancho", async () => {
  const view = await show(me());
  assert.equal(view.scrolls()[0].props.contentContainerStyle[1].maxWidth, 560);
  await view.close();
});

const { LoadError } = await import("../../components/studio/load-error.tsx");

async function showError(platform: string) {
  Object.assign(screen, {
    platform, language: "es", reloads: 0, signOuts: 0, alerts: [], signOut: async () => {},
  });
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(LoadError)); });
  const only = (type: string) => root.root.findAll((node) => String(node.type) === type)[0];
  return { only, close: () => act(async () => root.unmount()) };
}

test("la pantalla de error reintenta y confirma antes de cerrar sesión, con carga", async () => {
  for (const platform of ["ios", "android"]) {
    const view = await showError(platform);
    await act(async () => view.only("MessageState").props.onAction());
    assert.equal(screen.reloads, 1);

    assert.equal(view.only("Button").props.label, "Cerrar sesión");
    await act(async () => view.only("Button").props.onPress());
    const [{ title, message, buttons }] = screen.alerts;
    assert.deepEqual([title, message], ["¿Cerrar sesión?", spanish.studio.settings.signOutBody]);
    assert.deepEqual(buttons.map((button) => [button.text, button.style]), [
      ["Cancelar", "cancel"], ["Cerrar sesión", "destructive"],
    ]);
    assert.equal(screen.signOuts, 0);

    const done = Promise.withResolvers<void>();
    screen.signOut = () => done.promise;
    await act(async () => buttons[1].onPress!());
    assert.equal(screen.signOuts, 1);
    assert.equal(view.only("Button").props.loading, true);
    await act(async () => done.resolve());
    assert.equal(view.only("Button").props.loading, false);
    await view.close();
  }
});

test("un diálogo que sobrevive a la pantalla de error no cierra la sesión", async () => {
  const view = await showError("android");
  await act(async () => view.only("Button").props.onPress());
  await view.close();
  screen.alerts[0].buttons[1].onPress!();
  assert.equal(screen.signOuts, 0);
});

test("en la web la confirmación es la del navegador", async (context) => {
  const answers = [false, true];
  Object.assign(globalThis, { confirm: () => answers.shift() });
  context.after(() => void Reflect.deleteProperty(globalThis, "confirm"));
  const view = await showError("web");
  await act(async () => view.only("Button").props.onPress());
  assert.equal(screen.signOuts, 0);
  await act(async () => view.only("Button").props.onPress());
  assert.equal(screen.signOuts, 1);
  await view.close();
});
