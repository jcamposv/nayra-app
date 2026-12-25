import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { selections, thumbnails } from "../../scripts/test/gallery-runtime.ts";

const { GalleryProvider, useGallery } = await import("./gallery-context.tsx");
const expiresAt = "2099-01-01T00:00:00.000Z";
const thumb = { url: "https://example.test/thumbnail.jpg", expiresAt, width: 300, height: 450 };

async function mountGallery(context: TestContext) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let gallery!: ReturnType<typeof useGallery>;
  function ReadGallery() {
    gallery = useGallery();
    return null;
  }

  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(GalleryProvider, null, createElement(ReadGallery)));
  });
  assert.equal(gallery.session?.galleryId, "test-gallery");
  return {
    gallery: () => gallery,
    async flush() {
      await act(async () => context.mock.timers.tick(250));
    },
    async unmount() {
      await act(async () => root.unmount());
    },
  };
}

test("GalleryProvider pide como máximo las 100 miniaturas más recientes de 450 y genera en ese orden", async (context) => {
  const ids = Array.from({ length: 450 }, (_, i) => `foto-${i + 1}`);
  const recent = ids.slice(-100).reverse();
  const missing = [recent[3], recent[0], recent[1], recent[2]];
  const urls = context.mock.method(thumbnails, "urls", async () => ({ urls: [], missing }));
  const preview = context.mock.method(thumbnails, "preview", async () => thumb);
  const app = await mountGallery(context);
  try {
    app.gallery().ensureUrls(ids);
    await app.flush();
    assert.deepEqual(urls.mock.calls.map(({ arguments: args }) => args), [["test-token", recent]]);
    assert.deepEqual(preview.mock.calls.map(({ arguments: args }) => args[1]), recent.slice(0, 4));
    assert.equal(app.gallery().urls[recent[0]]?.url, thumb.url);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider evita duplicados durante el lote y la generación y permite reintentar tras un fallo", async (context) => {
  const batch = Promise.withResolvers<{ urls: []; missing: string[] }>();
  const generated = Promise.withResolvers<typeof thumb>();
  const urls = context.mock.method(thumbnails, "urls", async (_token: string, ids: string[]) => {
    if (ids.includes("pendiente")) return batch.promise;
    if (ids.includes("fallida")) throw new Error("Sin conexión");
    return { urls: ids.map((id) => ({ id, ...thumb })), missing: [] };
  });
  const preview = context.mock.method(thumbnails, "preview", () => generated.promise);
  const app = await mountGallery(context);
  try {
    app.gallery().ensureUrls(["pendiente"]);
    await app.flush();
    app.gallery().ensureUrls(["pendiente", "nueva"]);
    await app.flush();
    assert.deepEqual(urls.mock.calls.map(({ arguments: args }) => args[1]), [["pendiente"], ["nueva"]]);

    await act(async () => batch.resolve({ urls: [], missing: ["pendiente"] }));
    assert.equal(preview.mock.callCount(), 1);
    app.gallery().ensureUrls(["pendiente", "fallida"]);
    await app.flush();
    await act(async () => generated.reject(new Error("Sin conexión")));
    app.gallery().ensureUrls(["fallida", "pendiente"]);
    await app.flush();
    assert.deepEqual(urls.mock.calls.map(({ arguments: args }) => args[1]), [
      ["pendiente"], ["nueva"], ["fallida"], ["pendiente", "fallida"],
    ]);
  } finally {
    await app.unmount();
  }
});


test("GalleryProvider atiende un fallo de imagen al terminar el lote que contiene su id", async (context) => {
  const generated = Promise.withResolvers<typeof thumb>();
  const urls = context.mock.method(thumbnails, "urls", async (_token: string, ids: string[]) => ({
    urls: ids.filter((id) => id === "visible").map((id) => ({ id, ...thumb })),
    missing: ids.filter((id) => id === "generando"),
  }));
  context.mock.method(thumbnails, "preview", () => generated.promise);
  const app = await mountGallery(context);
  try {
    app.gallery().ensureUrls(["visible", "generando"]);
    await app.flush();
    assert.equal(app.gallery().urls.visible?.url, thumb.url);
    await act(async () => app.gallery().markStale("visible"));
    await app.flush();
    assert.equal(urls.mock.callCount(), 1);
    await act(async () => generated.resolve(thumb));
    assert.deepEqual(urls.mock.calls.map(({ arguments: args }) => args[1]), [
      ["generando", "visible"], ["visible"],
    ]);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider marca la favorita al instante y la revierte si no se pudo guardar", async (context) => {
  const saving = Promise.withResolvers<{ selected: boolean; count: number }>();
  const toggles = context.mock.method(selections, "toggle", () => saving.promise);
  const app = await mountGallery(context);
  try {
    let result!: Promise<string>;
    await act(async () => {
      result = app.gallery().toggle("foto-1");
    });
    assert.equal(app.gallery().selected.has("foto-1"), true);
    // Un segundo toque mientras se guarda no manda otro cambio.
    await act(async () => void app.gallery().toggle("foto-1"));
    assert.equal(toggles.mock.callCount(), 1);

    await act(async () => saving.reject(new Error("Sin conexión")));
    assert.equal(await result, "error");
    assert.equal(app.gallery().selected.has("foto-1"), false);

    // «Reintentar»: con red, queda guardada.
    toggles.mock.mockImplementation(async () => ({ selected: true, count: 1 }));
    await act(async () => {
      result = app.gallery().toggle("foto-1");
    });
    assert.equal(await result, "ok");
    assert.equal(app.gallery().selected.has("foto-1"), true);
  } finally {
    await app.unmount();
  }
});
