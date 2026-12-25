import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { ApiError, thumbnails } from "../../scripts/test/gallery-runtime.ts";

const { usePhotoPreviews } = await import("./use-photo-previews.ts");
const FAR = "2099-01-01T00:00:00.000Z";
const preview = (id: string, expiresAt = FAR) => ({
  url: `https://example.test/${id}.jpg`,
  expiresAt,
  width: 1600,
  height: 1067,
});

const ready = (id: string, expiresAt = FAR) => ({
  status: "ready",
  url: preview(id).url,
  expiresAt: Date.parse(expiresAt),
});

async function mountViewer(wanted: string[], onSessionInvalid: () => void = () => {}) {
  let viewer!: ReturnType<typeof usePhotoPreviews>;
  function Viewer({ ids }: { ids: string[] }) {
    viewer = usePhotoPreviews("test-token", ids.join(","), onSessionInvalid);
    return null;
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(Viewer, { ids: wanted }));
  });
  return {
    viewer: () => viewer,
    async show(ids: string[]) {
      await act(async () => root.update(createElement(Viewer, { ids })));
    },
    async unmount() {
      await act(async () => root.unmount());
    },
  };
}

test("una vista previa que llega después de deslizar no deja la foto cargando para siempre", async (context) => {
  const pending = new Map<string, PromiseWithResolvers<ReturnType<typeof preview>>>();
  const requests = context.mock.method(thumbnails, "preview", (_token: string, id: string) => {
    const deferred = Promise.withResolvers<ReturnType<typeof preview>>();
    pending.set(id, deferred);
    return deferred.promise;
  });
  const app = await mountViewer(["a", "b"]);
  try {
    assert.equal(app.viewer().previews.a, undefined);
    // Se desliza antes de que llegue «a».
    await app.show(["b", "c"]);
    await act(async () => pending.get("a")?.resolve(preview("a")));
    await app.show(["a", "b"]);
    assert.deepEqual(app.viewer().previews.a, ready("a"));
    assert.deepEqual(requests.mock.calls.map(({ arguments: args }) => args[1]), ["a", "b", "c"]);
  } finally {
    await app.unmount();
  }
});

test("una vista previa fallida ofrece reintentar y se recupera", async (context) => {
  let online = false;
  const requests = context.mock.method(thumbnails, "preview", async (_token: string, id: string) => {
    if (!online) throw new Error("Sin conexión");
    return preview(id);
  });
  const app = await mountViewer(["a"]);
  try {
    assert.deepEqual(app.viewer().previews.a, { status: "error" });
    online = true;
    await act(async () => app.viewer().retry("a"));
    assert.deepEqual(app.viewer().previews.a, ready("a"));
    assert.equal(requests.mock.callCount(), 2);
  } finally {
    await app.unmount();
  }
});

test("si la imagen no abre se pide otra firma una vez antes de mostrar el error", async (context) => {
  const requests = context.mock.method(thumbnails, "preview", async (_token: string, id: string) => preview(id));
  const app = await mountViewer(["a"]);
  try {
    // Firma caducada con la app en segundo plano: la imagen falla al abrir.
    await act(async () => app.viewer().fail("a"));
    assert.equal(requests.mock.callCount(), 2);
    assert.deepEqual(app.viewer().previews.a, ready("a"));

    // Vuelve a fallar: ya no se insiste sola, queda «Reintentar».
    await act(async () => app.viewer().fail("a"));
    assert.equal(requests.mock.callCount(), 2);
    assert.deepEqual(app.viewer().previews.a, { status: "error" });
  } finally {
    await app.unmount();
  }
});

test("una vista previa con la firma caducada se renueva al volver a la foto, sin quitarla", async (context) => {
  const past = "2020-01-01T00:00:00.000Z";
  const renewal = Promise.withResolvers<ReturnType<typeof preview>>();
  const requests = context.mock.method(thumbnails, "preview", (_token: string, id: string) =>
    requests.mock.callCount() === 0 ? Promise.resolve(preview(id, past)) : renewal.promise,
  );
  const app = await mountViewer(["a"]);
  try {
    assert.deepEqual(app.viewer().previews.a, ready("a", past));
    await app.show(["b"]);
    await app.show(["a"]);
    assert.deepEqual(requests.mock.calls.map(({ arguments: args }) => args[1]), ["a", "b", "a"]);
    // Mientras llega la firma nueva la foto sigue a la vista.
    assert.deepEqual(app.viewer().previews.a, ready("a", past));
    await act(async () => renewal.resolve(preview("a")));
    assert.deepEqual(app.viewer().previews.a, ready("a"));
  } finally {
    await app.unmount();
  }
});

test("con la sesión vencida se sale de la galería en vez de ofrecer un reintento que no sirve", async (context) => {
  context.mock.method(thumbnails, "preview", async () => {
    throw new ApiError("session_invalid");
  });
  const expired = context.mock.fn();
  const app = await mountViewer(["a"], expired);
  try {
    assert.equal(expired.mock.callCount(), 1);
  } finally {
    await app.unmount();
  }
});

test("recorrer muchas fotos no acumula una entrada por foto", async (context) => {
  context.mock.method(thumbnails, "preview", async (_token: string, id: string) => preview(id));
  const ids = Array.from({ length: 50 }, (_, i) => `foto-${i}`);
  const app = await mountViewer(ids.slice(0, 2));
  try {
    for (let i = 1; i < ids.length; i += 1) await app.show(ids.slice(i - 1, i + 2));
    const kept = Object.keys(app.viewer().previews);
    assert.ok(kept.length <= 11, `quedaron ${kept.length}`);
    // Las que se ven siguen ahí.
    assert.deepEqual(app.viewer().previews["foto-49"], ready("foto-49"));
    assert.deepEqual(app.viewer().previews["foto-48"], ready("foto-48"));
  } finally {
    await app.unmount();
  }
});

test("la foto en la que se para no se suelta aunque las que se pasaron respondan después", async (context) => {
  const pending = new Map<string, PromiseWithResolvers<ReturnType<typeof preview>>>();
  const requests = context.mock.method(thumbnails, "preview", (_token: string, id: string) => {
    const deferred = Promise.withResolvers<ReturnType<typeof preview>>();
    pending.set(id, deferred);
    return deferred.promise;
  });
  const passed = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const app = await mountViewer(["p0"]);
  try {
    for (const id of passed.slice(1)) await app.show([id]);
    await app.show(["q"]);
    await act(async () => pending.get("q")?.resolve(preview("q")));
    for (const id of passed) await act(async () => pending.get(id)?.resolve(preview(id)));

    assert.deepEqual(app.viewer().previews.q, ready("q"));
    assert.ok(Object.keys(app.viewer().previews).length <= 11);
    assert.equal(requests.mock.calls.filter(({ arguments: args }) => args[1] === "q").length, 1);
  } finally {
    await app.unmount();
  }
});

test("si la imagen renovada abre bien, una caducidad posterior se vuelve a renovar sola", async (context) => {
  const requests = context.mock.method(thumbnails, "preview", async (_token: string, id: string) => preview(id));
  const app = await mountViewer(["a"]);
  try {
    await act(async () => app.viewer().fail("a"));
    await act(async () => app.viewer().loaded("a"));
    // Horas después la firma caduca otra vez.
    await act(async () => app.viewer().fail("a"));
    assert.equal(requests.mock.callCount(), 3);
    assert.deepEqual(app.viewer().previews.a, ready("a"));
  } finally {
    await app.unmount();
  }
});
