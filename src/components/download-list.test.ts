import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import type { FlatList, View as NativeView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { AccessibilityInfo, Platform } from "../../scripts/test/download-grid-runtime.ts";

const { DownloadList } = await import("./download-list.tsx");
const { DeliveryTile, SelectableTile } = await import("./download-photo-tile.tsx");
const { tileSelection, visibleThumbIds } = await import("../lib/download-photo-layout.ts");
const { useDownloadThumbnails } = await import("../lib/use-download-thumbnails.ts");
const { useDownloadResultScroll } = await import("../lib/use-download-result-scroll.ts");
type Photo = import("../api/client").DownloadItem;
type SaveOutcome = import("../lib/gallery-download").SaveOutcome;

const photo = { photoId: "photo-id", name: "example.jpg", code: "007", url: "https://example.test/original" };
const items = Array.from({ length: 600 }, (_, i) => ({ ...photo, photoId: String(i) }));
const header = createElement("TestHeader");
const footer = createElement("TestFooter");
const tileStyle = { width: 114 };
const listProps = {
  listRef: { current: null }, items, header, footer, tileWidth: tileStyle.width,
  renderItem: () => null, contentContainerStyle: { maxWidth: 390 },
  onViewableItemsChanged: () => {}, onContentSizeChange: () => {}, onScrollBeginDrag: () => {},
};
type Measure = (x: number, y: number, width: number, height: number) => void;

test("configura tres columnas, conserva la cabecera y el pie y calcula la última fila", async (context) => {
  const onContentSizeChange = context.mock.fn();
  const onViewableItemsChanged = context.mock.fn();
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DownloadList, { ...listProps, onContentSizeChange, onViewableItemsChanged }));
  });
  try {
    const list = () => root.root.findByProps({ numColumns: 3 });
    assert.equal(list().props.data, items);
    assert.equal(list().props.ListHeaderComponent.props.children, header);
    assert.equal(list().props.ListFooterComponent, footer);
    assert.equal(list().props.keyExtractor(photo, 2), "id:photo-id");
    assert.equal(list().props.initialNumToRender, 5);
    assert.equal(list().props.windowSize, 5);
    assert.equal(list().props.maxToRenderPerBatch, 5);
    assert.equal(list().props.removeClippedSubviews, false);
    assert.deepEqual(list().props.viewabilityConfig, { itemVisiblePercentThreshold: 1 });
    assert.equal(list().props.onViewableItemsChanged, onViewableItemsChanged);
    assert.equal(list().props.onContentSizeChange, onContentSizeChange);
    assert.equal(list().props.contentContainerStyle[1], listProps.contentContainerStyle);
    assert.equal(list().props.keyboardShouldPersistTaps, "handled");

    await act(async () => {
      list().props.ListHeaderComponent.props.onLayout({ nativeEvent: { layout: { height: 240 } } });
    });
    assert.deepEqual(list().props.getItemLayout(items, 199), {
      index: 199,
      length: 223, // 114 × 1,5 de foto, 44 de texto y 8 entre filas.
      offset: 8 + 240 + 199 * 223,
    });
  } finally {
    await act(async () => root.unmount());
  }
});

test("amplía la ventana con lector de pantalla, limita las filas iniciales y escucha cambios", async (context) => {
  const remove = context.mock.fn();
  let change!: (enabled: boolean) => void;
  context.mock.method(AccessibilityInfo, "isScreenReaderEnabled", async () => true);
  const subscribe = context.mock.method(AccessibilityInfo, "addEventListener", (_event: string, listener: (enabled: boolean) => void) => {
    change = listener;
    return { remove };
  });
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DownloadList, { ...listProps, items: items.slice(0, 61) }));
  });
  try {
    const list = () => root.root.findByProps({ numColumns: 3 });
    assert.equal(subscribe.mock.calls[0].arguments[0], "screenReaderChanged");
    assert.equal(list().props.windowSize, 21);
    assert.equal(list().props.initialNumToRender, 21);
    assert.equal(list().props.maxToRenderPerBatch, 15);
    await act(async () => root.update(createElement(DownloadList, listProps)));
    assert.equal(list().props.initialNumToRender, 120);
    await act(async () => change(false));
    assert.equal(list().props.windowSize, 5);
    assert.equal(list().props.initialNumToRender, 5);
    assert.equal(list().props.maxToRenderPerBatch, 5);
    await act(async () => change(true));
    assert.equal(list().props.windowSize, 21);
  } finally {
    await act(async () => root.unmount());
  }
  assert.equal(remove.mock.callCount(), 1);
});

test("distingue fotos marcadas, sin marcar y no disponibles aunque estuvieran marcadas", () => {
  const savable = new Set(["a", "b"]);
  const picked = new Set(["a", "c"]);
  assert.equal(tileSelection("a", savable, picked), "checked");
  assert.equal(tileSelection("b", savable, picked), "unchecked");
  assert.equal(tileSelection("c", savable, picked), "unavailable");
});

test("pide las miniaturas visibles y las cercanas sin salir de la lista ni usar ids ausentes", () => {
  const photos = ["a", "b", undefined, "d", "e", "f"];
  const idOf = (id: string | undefined) => id;
  assert.deepEqual(visibleThumbIds(photos, [0], idOf, 1), ["a", "b"]);
  assert.deepEqual(visibleThumbIds(photos, [3, 2], idOf, 1), ["b", "d", "e"]);
  assert.deepEqual(visibleThumbIds(photos, [5], idOf, 1), ["e", "f"]);
  assert.deepEqual(visibleThumbIds(photos, [], idOf, 1), []);
});

test("pide de nuevo la ventana con el margen de dos filas al llegar el mapa de códigos", async (context) => {
  const ensureUrls = context.mock.fn();
  const legacyItems = items.slice(0, 30).map((item) => ({ ...item, code: item.photoId, photoId: undefined }));
  const getPhotoId = (item: Photo) => item.code;
  function Thumbnails({ resolve }: { resolve: (item: Photo) => string | undefined }) {
    const onViewable = useDownloadThumbnails(legacyItems, resolve, ensureUrls);
    return createElement("TestList", { testID: "test-list", onViewable });
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(Thumbnails, { resolve: () => undefined }));
  });
  try {
    const visible = legacyItems.slice(15, 18).map((item, index) => ({
      index: index + 15, item, key: item.code, isViewable: true,
    }));
    root.root.findByProps({ testID: "test-list" }).props.onViewable({ viewableItems: visible, changed: visible });
    assert.equal(ensureUrls.mock.callCount(), 0);
    await act(async () => root.update(createElement(Thumbnails, { resolve: getPhotoId })));
    assert.deepEqual(ensureUrls.mock.calls[0].arguments, [legacyItems.slice(9, 24).map(getPhotoId)]);
  } finally {
    await act(async () => root.unmount());
  }
});

function mockFrames(context: import("node:test").TestContext) {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  context.mock.method(globalThis, "requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  context.mock.method(globalThis, "cancelAnimationFrame", (frame: number) => { frames.delete(frame); });
  return () => {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(0);
  };
}

test("corrige el salto al pie si el tamaño llega tarde y deja de esperar si el alto no cambia", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const runFrame = mockFrames(context);
  const scrollToEnd = context.mock.fn();
  const list = { current: { scrollToEnd } as unknown as FlatList<Photo> };
  const result: SaveOutcome = { kind: "done", album: null, saved: 1, total: 1, failed: [], unavailable: 0 };
  function Result({ batch, sharing, error = null }: {
    batch: SaveOutcome | null; sharing?: boolean; error?: string | null;
  }) {
    const events = useDownloadResultScroll(list, batch, false, error);
    return createElement("TestList", { testID: "test-list", sharing, ...events });
  }
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(Result, { batch: null }));
  });
  try {
    const events = () => root.root.findByProps({ testID: "test-list" }).props;
    const resize = () => events().onContentSizeChange();
    resize();
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 0);
    await act(async () => root.update(createElement(Result, { batch: result })));
    resize();
    resize();
    runFrame();
    assert.deepEqual(scrollToEnd.mock.calls[0].arguments, [{ animated: true }]);
    resize();
    await act(async () => root.update(createElement(Result, { batch: result, sharing: true })));
    await act(async () => root.update(createElement(Result, { batch: result, sharing: false })));
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 1);
    await act(async () => root.update(createElement(Result, { batch: { ...result } })));
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 2);
    // Fabric puede entregar el nuevo tamaño después del frame de respaldo.
    resize();
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 3);
    resize();
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 3);
    await act(async () => root.update(createElement(Result, { batch: { ...result }, error: "No se pudo compartir" })));
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 4);
    const lastBatch = { ...result };
    await act(async () => root.update(createElement(Result, { batch: lastBatch })));
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 5);
    events().onScrollBeginDrag();
    await act(async () => root.update(createElement(Result, { batch: lastBatch, sharing: true })));
    resize();
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 5);

    // El resultado conserva el alto y el cliente no arrastra la lista.
    await act(async () => root.update(createElement(Result, { batch: { ...lastBatch, saved: 2, total: 2 } })));
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 6);
    context.mock.timers.tick(501);
    resize();
    runFrame();
    assert.equal(scrollToEnd.mock.callCount(), 6);
  } finally {
    await act(async () => root.unmount());
  }
});

test("la tarjeta marcada anuncia su estado, usa caché de memoria y envía la clave de la foto", async (context) => {
  const onPick = context.mock.fn();
  const props = {
    item: photo, index: 6, tileStyle, selection: "checked" as const, disabled: false, onPick,
    thumb: "https://example.test/thumb", photoId: photo.photoId,
  };
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(SelectableTile, props));
  });
  try {
    const tile = root.root.findByProps({ accessibilityRole: "checkbox" });
    assert.deepEqual(tile.props.accessibilityState, { checked: true, disabled: false });
    assert.equal(tile.props.accessibilityLabel, "download.photo 7, gallery.photoCode 007");
    assert.equal(tile.props.style({ pressed: false })[0], tileStyle);
    const image = root.root.findByProps({ transition: 140 });
    assert.equal(image.props.cachePolicy, "memory-disk");
    assert.equal(image.props.source.cacheKey, photo.photoId);
    tile.props.onPress();
    assert.deepEqual(onPick.mock.calls[0].arguments, ["id:photo-id"]);
    const state = tile.props.accessibilityState;
    await act(async () => root.update(createElement(SelectableTile, props)));
    assert.equal(tile.props.accessibilityState, state);
    await act(async () => root.update(createElement(SelectableTile, {
      item: photo, index: 6, tileStyle, selection: "unavailable", disabled: false, onPick,
    })));
    const unavailable = root.root.findByProps({ accessibilityRole: "checkbox" });
    assert.deepEqual(unavailable.props.accessibilityState, { checked: false, disabled: true });
    assert.equal(unavailable.props.disabled, true);
    unavailable.props.onPress?.();
    assert.equal(onPick.mock.callCount(), 1);
  } finally {
    await act(async () => root.unmount());
  }
});

test("la tarjeta de entrega abre la foto y ancla la hoja de iPad al modal", async (context) => {
  const container = {
    current: { measureInWindow: (report: Measure) => report(20, 80, 700, 900) } as NativeView,
  };
  const onOpen = context.mock.fn(async () => {});
  const onShare = context.mock.fn(async () => {});
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DeliveryTile, {
      item: photo, index: 6, tileStyle, disabled: false, sharing: false, container, onOpen, onShare,
    }), {
      createNodeMock: () => ({ measureInWindow: (report: Measure) => report(200, 240, 44, 44) }),
    });
  });
  try {
    root.root.findByProps({ accessibilityLabel: "download.photo 7, gallery.photoCode 007" }).props.onPress();
    root.root.findByProps({ accessibilityLabel: "download.share.photo 7" }).props.onPress();
    assert.deepEqual(onOpen.mock.calls[0].arguments, [photo]);
    assert.deepEqual(onShare.mock.calls[0].arguments, [photo, 6, { x: 180, y: 160, width: 44, height: 44 }]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("en iPad comparte una sola vez sin ancla si se desmonta la tarjeta antes de recibir su medida", async (context) => {
  const runFrame = mockFrames(context);
  let reportButton!: Measure;
  const container = {
    current: { measureInWindow: (report: Measure) => report(20, 80, 700, 900) } as NativeView,
  };
  const onShare = context.mock.fn(async () => {});
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DeliveryTile, {
      item: photo, index: 6, tileStyle, disabled: false, sharing: false, container,
      onOpen: async () => {}, onShare,
    }), {
      createNodeMock: () => ({ measureInWindow: (report: Measure) => { reportButton = report; } }),
    });
  });
  root.root.findByProps({ accessibilityLabel: "download.share.photo 7" }).props.onPress();
  await act(async () => root.unmount());
  assert.equal(onShare.mock.callCount(), 0);
  runFrame();
  assert.equal(onShare.mock.callCount(), 1);
  assert.deepEqual(onShare.mock.calls[0].arguments, [photo, 6, undefined]);
  reportButton(200, 240, 44, 44);
  runFrame();
  assert.equal(onShare.mock.callCount(), 1);
});


for (const [name, os] of [["iPhone", "ios"], ["Android", "android"]]) {
  test(`comparte sin ancla en ${name} aunque falte el contenedor`, async (context) => {
    const original = { ...Platform };
    const onShare = context.mock.fn(async () => {});
    let root: ReactTestRenderer | undefined;
    try {
      Object.assign(Platform, { OS: os, isPad: false });
      await act(async () => {
        root = create(createElement(DeliveryTile, {
          item: photo, index: 6, tileStyle, disabled: false, sharing: false,
          container: { current: null }, onOpen: async () => {}, onShare,
        }));
      });
      root!.root.findByProps({ accessibilityLabel: "download.share.photo 7" }).props.onPress();
      assert.equal(onShare.mock.callCount(), 1);
      assert.deepEqual(onShare.mock.calls[0].arguments, [photo, 6]);
    } finally {
      await act(async () => root?.unmount());
      Object.assign(Platform, original);
    }
  });
}
