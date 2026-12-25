import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { thumbnails } from "../../scripts/test/gallery-runtime.ts";

const { usePhotoPreviews } = await import("./use-photo-previews.ts");
const preview = (id: string) => ({
  url: `https://example.test/${id}.jpg`,
  expiresAt: "2099-01-01T00:00:00.000Z",
  width: 1600,
  height: 1067,
});

async function mountViewer(wanted: string[]) {
  let viewer!: ReturnType<typeof usePhotoPreviews>;
  function Viewer({ ids }: { ids: string[] }) {
    viewer = usePhotoPreviews("test-token", ids);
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
    assert.deepEqual(app.viewer().previews.a, { status: "ready", url: preview("a").url });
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
    assert.deepEqual(app.viewer().previews.a, { status: "ready", url: preview("a").url });
    assert.equal(requests.mock.callCount(), 2);

    // La imagen no abre (firma caducada): vuelve a «falló» con su reintento.
    await act(async () => app.viewer().fail("a"));
    assert.deepEqual(app.viewer().previews.a, { status: "error" });
  } finally {
    await app.unmount();
  }
});
