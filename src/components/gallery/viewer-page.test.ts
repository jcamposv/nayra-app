import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { imageMounts } from "../../../scripts/test/viewer-page-runtime.ts";

const { ViewerPage } = await import("./viewer-page.tsx");
type Props = Parameters<typeof ViewerPage>[0];

async function mountPage(context: { mock: import("node:test").TestContext["mock"] }, preview: Props["preview"]) {
  const onImageError = context.mock.fn();
  const onImageLoad = context.mock.fn();
  let root!: ReactTestRenderer;
  const page = (id: string, state: Props["preview"]) =>
      createElement(ViewerPage, {
        id,
        width: 400,
        height: 800,
        thumbUrl: "https://example.test/thumb.jpg",
        ratio: 1.5,
        label: "Foto 1 de 2",
        preview: state,
        zoomed: false,
        onZoomChange: () => {},
        onRetry: () => {},
        onImageError,
        onImageLoad,
      });
  await act(async () => {
    root = create(page("a", preview));
  });
  const image = () => root.root.findByType("Image" as never);
  return { image: image(), find: image, page, onImageError, onImageLoad, root };
}

test("sin vista previa, un error de la imagen (Android avisa con la fuente vacía) no cuenta como fallo", async (context) => {
  const page = await mountPage(context, undefined);
  try {
    assert.equal(page.image.props.source, null);
    await act(async () => {
      page.image.props.onError();
      page.image.props.onError();
    });
    assert.equal(page.onImageError.mock.callCount(), 0);
    // Lo que cargó es la miniatura, no la vista previa.
    await act(async () => page.image.props.onLoad());
    assert.equal(page.onImageLoad.mock.callCount(), 0);
  } finally {
    await act(async () => page.root.unmount());
  }
});

test("con la vista previa lista, el error y la carga de la imagen sí se avisan", async (context) => {
  const page = await mountPage(context, {
    status: "ready",
    url: "https://example.test/a.jpg",
    expiresAt: Date.parse("2099-01-01T00:00:00.000Z"),
  });
  try {
    await act(async () => {
      page.image.props.onError();
      page.image.props.onLoad();
    });
    assert.deepEqual(page.onImageError.mock.calls.map(({ arguments: args }) => args), [["a"]]);
    assert.deepEqual(page.onImageLoad.mock.calls.map(({ arguments: args }) => args), [["a"]]);
  } finally {
    await act(async () => page.root.unmount());
  }
});

test("al reciclar la página para otra foto, la imagen es una vista nueva y no hereda la descarga anterior", async (context) => {
  const page = await mountPage(context, {
    status: "ready",
    url: "https://example.test/a.jpg",
    expiresAt: Date.parse("2099-01-01T00:00:00.000Z"),
  });
  try {
    imageMounts.length = 0;
    // Misma foto con otro estado: la vista se conserva.
    await act(async () => page.root.update(page.page("a", undefined)));
    assert.deepEqual(imageMounts, []);
    // Otra foto, todavía sin vista previa (el caso que dejaba la imagen anterior).
    await act(async () => page.root.update(page.page("b", undefined)));
    assert.deepEqual(imageMounts, ["b"]);
    assert.equal(page.find().props.source, null);
    assert.deepEqual(page.find().props.placeholder, { uri: "https://example.test/thumb.jpg", cacheKey: "b" });
  } finally {
    await act(async () => page.root.unmount());
  }
});
