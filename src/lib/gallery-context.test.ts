import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  ApiError,
  galleries,
  manifestOf,
  router,
  selections,
  thumbnails,
} from "../../scripts/test/gallery-runtime.ts";

const { GalleryProvider, useGallery } = await import("./gallery-context.tsx");
const expiresAt = "2099-01-01T00:00:00.000Z";
const thumb = { url: "https://example.test/thumbnail.jpg", expiresAt, width: 300, height: 450 };

async function mountGallery(
  context: TestContext,
  onRender?: (gallery: ReturnType<typeof useGallery>) => void,
  galleryId = "test-gallery",
) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let gallery!: ReturnType<typeof useGallery>;
  function ReadGallery() {
    gallery = useGallery();
    onRender?.(gallery);
    return null;
  }

  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(GalleryProvider, null, createElement(ReadGallery)));
  });
  assert.equal(gallery.session?.galleryId, galleryId);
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
      result = app.gallery().toggle("foto-1", true);
    });
    assert.equal(app.gallery().selected.has("foto-1"), true);
    // Se manda el valor que se quiere, no «alternar».
    assert.deepEqual(toggles.mock.calls[0].arguments, ["test-token", "foto-1", true]);

    await act(async () => saving.reject(new Error("Sin conexión")));
    assert.equal(await result, "error");
    assert.equal(app.gallery().selected.has("foto-1"), false);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider: «Reintentar» tras una respuesta perdida no deshace lo que el servidor ya guardó", async (context) => {
  // Servidor en memoria como la API: deja el valor pedido (o alterna si no llega).
  const server = new Set<string>();
  let loseResponse = true;
  context.mock.method(selections, "toggle", async (_token: string, id: string, selected?: boolean) => {
    const on = selected ?? !server.has(id);
    if (on) server.add(id);
    else server.delete(id);
    if (loseResponse) throw new ApiError("offline");
    return { selected: on, count: server.size };
  });
  const app = await mountGallery(context);
  try {
    let result!: string;
    await act(async () => {
      result = await app.gallery().toggle("foto-1", true);
    });
    assert.equal(result, "error");
    assert.equal(server.has("foto-1"), true, "el servidor sí la guardó");
    assert.equal(app.gallery().selected.has("foto-1"), false);

    // El reintento manda el mismo valor que se quería.
    loseResponse = false;
    await act(async () => {
      result = await app.gallery().toggle("foto-1", true);
    });
    assert.equal(result, "ok");
    assert.equal(server.has("foto-1"), true);
    assert.equal(app.gallery().selected.has("foto-1"), true);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider: con toques rápidos sobre la misma foto gana el último valor pedido", async (context) => {
  const first = Promise.withResolvers<{ selected: boolean; count: number }>();
  const toggles = context.mock.method(
    selections,
    "toggle",
    (_token: string, _id: string, selected: boolean) =>
      toggles.mock.callCount() === 0 ? first.promise : Promise.resolve({ selected, count: 0 }),
  );
  const app = await mountGallery(context);
  try {
    let results!: Promise<string[]>;
    await act(async () => {
      results = Promise.all([
        app.gallery().toggle("foto-1", true),
        app.gallery().toggle("foto-1", false),
      ]);
    });
    // El segundo toque no se pierde ni sale antes de que termine el primero.
    assert.equal(toggles.mock.callCount(), 1);
    assert.equal(app.gallery().selected.has("foto-1"), false);

    await act(async () => first.resolve({ selected: true, count: 1 }));
    assert.deepEqual(await results, ["ok", "ok"]);
    assert.deepEqual(toggles.mock.calls.map(({ arguments: args }) => args[2]), [true, false]);
    assert.equal(app.gallery().selected.has("foto-1"), false);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider: en el tope del paquete avisa sin marcar ni llamar al servidor", async (context) => {
  context.mock.method(galleries, "manifest", async (stored: Parameters<typeof manifestOf>[0]) => {
    const loaded = manifestOf(stored, { selectionLimit: 1 });
    loaded.manifest.selectedPhotoIds = ["ya-marcada"];
    return loaded;
  });
  const toggles = context.mock.method(selections, "toggle", async () => ({ selected: true, count: 2 }));
  const sizes: number[] = [];
  const app = await mountGallery(context, (gallery) => sizes.push(gallery.selected.size));
  try {
    let result!: string;
    await act(async () => {
      result = await app.gallery().toggle("otra", true);
    });
    assert.equal(result, "limit_reached");
    assert.equal(toggles.mock.callCount(), 0);
    assert.ok(Math.max(...sizes) <= 1, "el contador nunca pasa del tope");

    // Quitar una favorita sí se puede en el tope.
    await act(async () => {
      result = await app.gallery().toggle("ya-marcada", false);
    });
    assert.equal(toggles.mock.callCount(), 1);
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider: la respuesta tardía de otra galería no pisa la que se eligió", async (context) => {
  const a = { galleryId: "A", token: "token-A" };
  const b = { galleryId: "B", token: "token-B" };
  let active = a;
  context.mock.method(galleries, "active", async () => active);
  const app = await mountGallery(context, undefined, "A");
  try {
    const slowA = Promise.withResolvers<ReturnType<typeof manifestOf>>();
    const slowB = Promise.withResolvers<ReturnType<typeof manifestOf>>();
    context.mock.method(galleries, "manifest", (stored: typeof a) =>
      stored.galleryId === "A" ? slowA.promise : slowB.promise,
    );
    // Reintento de A en vuelo; el cliente elige B en «Tus galerías».
    await act(async () => app.gallery().retry());
    active = b;
    await act(async () => app.gallery().retry());
    await act(async () => slowB.resolve(manifestOf(b)));
    assert.equal(app.gallery().loading, false);
    await act(async () => slowA.resolve(manifestOf(a)));

    assert.equal(app.gallery().manifest?.gallery.id, "B");
    assert.equal(app.gallery().session?.galleryId, "B");
    assert.equal(app.gallery().error, null);

    // Y los corazones salen con el token de B.
    const toggles = context.mock.method(selections, "toggle", async () => ({ selected: true, count: 1 }));
    await act(async () => void app.gallery().toggle("foto-de-B", true));
    assert.equal(toggles.mock.calls[0].arguments[0], "token-B");
  } finally {
    await app.unmount();
  }
});

test("GalleryProvider: un error tardío de otra galería no muestra error ni saca de la actual", async (context) => {
  const a = { galleryId: "A", token: "token-A" };
  const b = { galleryId: "B", token: "token-B" };
  let active = a;
  context.mock.method(galleries, "active", async () => active);
  const replaced = context.mock.method(router, "replace", () => {});
  const app = await mountGallery(context, undefined, "A");
  try {
    const slowA = Promise.withResolvers<ReturnType<typeof manifestOf>>();
    context.mock.method(galleries, "manifest", (stored: typeof a) =>
      stored.galleryId === "A" ? slowA.promise : Promise.resolve(manifestOf(stored)),
    );
    await act(async () => app.gallery().retry());
    active = b;
    await act(async () => app.gallery().retry());
    await act(async () => slowA.reject(new ApiError("session_invalid")));

    assert.equal(app.gallery().manifest?.gallery.id, "B");
    assert.equal(app.gallery().error, null);
    assert.equal(app.gallery().loading, false);
    assert.equal(replaced.mock.callCount(), 0);
  } finally {
    await app.unmount();
  }
});

for (const outcome of ["éxito", "error"] as const) {
  test(`GalleryProvider: un corazón de la galería anterior que responde tarde (${outcome}) no entra en la nueva`, async (context) => {
    const a = { galleryId: "A", token: "token-A" };
    const b = { galleryId: "B", token: "token-B" };
    let active = a;
    context.mock.method(galleries, "active", async () => active);
    const saving = Promise.withResolvers<{ selected: boolean; count: number }>();
    context.mock.method(selections, "toggle", () => saving.promise);
    const app = await mountGallery(context, undefined, "A");
    try {
      let result!: Promise<string>;
      await act(async () => {
        result = app.gallery().toggle("foto-de-A", true);
      });
      active = b;
      await act(async () => app.gallery().retry());
      assert.equal(app.gallery().selected.size, 0);

      await act(async () => {
        if (outcome === "éxito") saving.resolve({ selected: true, count: 1 });
        else saving.reject(new ApiError("offline"));
      });
      // Sin aviso: ese corazón ya no es de lo que se ve.
      assert.equal(await result, "ok");
      assert.equal(app.gallery().selected.size, 0);
    } finally {
      await app.unmount();
    }
  });
}

test("GalleryProvider: el tope también vale para una foto con otra petición en camino", async (context) => {
  context.mock.method(galleries, "manifest", async (stored: Parameters<typeof manifestOf>[0]) =>
    manifestOf(stored, { selectionLimit: 1 }),
  );
  const slow = Promise.withResolvers<{ selected: boolean; count: number }>();
  context.mock.method(selections, "toggle", (_token: string, id: string, selected: boolean) =>
    id === "x" ? slow.promise : Promise.resolve({ selected, count: 1 }),
  );
  const sizes: number[] = [];
  const app = await mountGallery(context, (gallery) => sizes.push(gallery.selected.size));
  try {
    // X en camino; el cliente la quita, marca Y (llega al tope) y vuelve a X.
    await act(async () => void app.gallery().toggle("x", true));
    await act(async () => void app.gallery().toggle("x", false));
    await act(async () => void app.gallery().toggle("y", true));
    let result!: string;
    await act(async () => {
      result = await app.gallery().toggle("x", true);
    });
    assert.equal(result, "limit_reached");
    assert.ok(Math.max(...sizes) <= 1, "el contador nunca pasa del tope");
    await act(async () => slow.resolve({ selected: true, count: 1 }));
  } finally {
    await app.unmount();
  }
});
