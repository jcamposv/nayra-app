import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  announcements,
  ApiError,
  galleries,
  manifestOf,
  selections,
} from "../../scripts/test/gallery-runtime.ts";

const { GalleryProvider, useGallery } = await import("./gallery-context.tsx");
const { useFavoriteToggle } = await import("./use-favorite-toggle.ts");

/** Servidor en memoria como la API: deja el valor pedido y puede perder la respuesta. */
function fakeServer(context: TestContext) {
  const saved = new Set<string>();
  const state = { loseResponse: true };
  const calls = context.mock.method(
    selections,
    "toggle",
    async (_token: string, id: string, selected?: boolean) => {
      const on = selected ?? !saved.has(id);
      if (on) saved.add(id);
      else saved.delete(id);
      if (state.loseResponse) throw new ApiError("offline");
      return { selected: on, count: saved.size };
    },
  );
  return { saved, state, calls };
}

async function mountScreen(context: TestContext) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  context.mock.method(galleries, "manifest", async (stored: Parameters<typeof manifestOf>[0]) => {
    const loaded = manifestOf(stored);
    loaded.manifest.photos = [{ id: "a", code: "001" }, { id: "b", code: "002" }];
    return loaded;
  });
  announcements.length = 0;
  let heart!: ReturnType<typeof useFavoriteToggle>;
  let gallery!: ReturnType<typeof useGallery>;
  function Screen() {
    gallery = useGallery();
    heart = useFavoriteToggle();
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(GalleryProvider, null, createElement(Screen)));
  });
  return {
    heart: () => heart,
    gallery: () => gallery,
    async unmount() {
      await act(async () => root.unmount());
    },
  };
}

test("«Reintentar» manda el mismo valor: la favorita que el servidor ya guardó queda marcada", async (context) => {
  const server = fakeServer(context);
  const app = await mountScreen(context);
  try {
    await act(async () => app.heart().onToggle("a", true));
    assert.equal(server.saved.has("a"), true, "el servidor la guardó aunque la respuesta se perdió");
    assert.equal(app.gallery().selected.has("a"), false);
    assert.equal(app.heart().notice, "gallery.saveFailedPhoto 001");
    assert.deepEqual(announcements, ["gallery.saveFailedPhoto 001"]);

    server.state.loseResponse = false;
    await act(async () => app.heart().onRetry?.());
    assert.equal(server.saved.has("a"), true);
    assert.equal(app.gallery().selected.has("a"), true);
    assert.equal(app.heart().notice, null);
    assert.equal(app.heart().onRetry, null);
    assert.deepEqual(server.calls.mock.calls.map(({ arguments: args }) => args[2]), [true, true]);
  } finally {
    await app.unmount();
  }
});

test("dos fotos que fallan seguidas se reintentan las dos", async (context) => {
  const server = fakeServer(context);
  const app = await mountScreen(context);
  try {
    await act(async () => app.heart().onToggle("a", true));
    await act(async () => app.heart().onToggle("b", true));
    assert.equal(app.heart().notice, "gallery.saveFailedMany");

    server.state.loseResponse = false;
    await act(async () => app.heart().onRetry?.());
    assert.deepEqual([...app.gallery().selected].sort(), ["a", "b"]);
    assert.equal(app.heart().notice, null);
  } finally {
    await app.unmount();
  }
});

test("el aviso de «no se pudo guardar» se cierra solo y no deja un reintento colgado", async (context) => {
  fakeServer(context);
  const app = await mountScreen(context);
  try {
    await act(async () => app.heart().onToggle("a", true));
    assert.notEqual(app.heart().onRetry, null);
    await act(async () => context.mock.timers.tick(6000));
    assert.equal(app.heart().notice, null);
    assert.equal(app.heart().onRetry, null);
  } finally {
    await app.unmount();
  }
});

test("volver a tocar una foto que falló retira su «Reintentar»: no pisa el cambio más nuevo", async (context) => {
  const server = fakeServer(context);
  const app = await mountScreen(context);
  try {
    await act(async () => app.heart().onToggle("a", true));
    assert.notEqual(app.heart().onRetry, null);

    // Antes de que se cierre el aviso: la marca (se guarda) y luego la quita.
    server.state.loseResponse = false;
    await act(async () => app.heart().onToggle("a", true));
    await act(async () => app.heart().onToggle("a", false));
    assert.equal(app.heart().onRetry, null);
    assert.equal(app.heart().notice, null);
    assert.equal(server.saved.has("a"), false);
    assert.equal(app.gallery().selected.has("a"), false);
  } finally {
    await app.unmount();
  }
});

test("con dos fallos, tocar una de las fotos deja el reintento solo para la otra", async (context) => {
  const server = fakeServer(context);
  const app = await mountScreen(context);
  try {
    await act(async () => app.heart().onToggle("a", true));
    await act(async () => app.heart().onToggle("b", true));
    server.state.loseResponse = false;
    await act(async () => app.heart().onToggle("a", false));
    assert.equal(app.heart().notice, "gallery.saveFailedPhoto 002");

    await act(async () => app.heart().onRetry?.());
    assert.deepEqual([...server.saved], ["b"]);
  } finally {
    await app.unmount();
  }
});
