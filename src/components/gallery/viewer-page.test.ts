import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import "../../../scripts/test/viewer-page-runtime.ts";

const { ViewerPage } = await import("./viewer-page.tsx");
type Props = Parameters<typeof ViewerPage>[0];

async function mountPage(context: { mock: import("node:test").TestContext["mock"] }, preview: Props["preview"]) {
  const onImageError = context.mock.fn();
  const onImageLoad = context.mock.fn();
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(
      createElement(ViewerPage, {
        id: "a",
        width: 400,
        height: 800,
        thumbUrl: "https://example.test/thumb.jpg",
        ratio: 1.5,
        label: "Foto 1 de 2",
        preview,
        zoomed: false,
        onZoomChange: () => {},
        onRetry: () => {},
        onImageError,
        onImageLoad,
      }),
    );
  });
  return { image: root.root.findByType("Image" as never), onImageError, onImageLoad, root };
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
