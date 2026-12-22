import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import type { View as NativeView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import "../../scripts/test/download-grid-runtime.ts";

const { DownloadPhotoGrid } = await import("./download-photo-grid.tsx");
const { DeliveryTile, SelectableTile } = await import("./download-photo-tile.tsx");
const photo = { photoId: "photo-id", name: "example.jpg", code: "007", url: "https://example.test/original" };

test("grid keeps both screen edges and supplies exact row offsets for a 600-photo list", async () => {
  const items = Array.from({ length: 600 }, (_, i) => ({ ...photo, photoId: String(i) }));
  const header = createElement("TestHeader");
  const footer = createElement("TestFooter");
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DownloadPhotoGrid, {
      listRef: { current: null }, items, header, footer,
      contentWidth: 390, centerForm: false, renderItem: () => null,
    }));
  });
  try {
    const list = () => root.root.findByProps({ numColumns: 3 });
    assert.equal(list().props.data, items);
    assert.equal(list().props.ListHeaderComponent.props.children, header);
    assert.equal(list().props.ListFooterComponent, footer);
    assert.equal(list().props.initialNumToRender, 5);

    await act(async () => {
      list().props.ListHeaderComponent.props.onLayout({ nativeEvent: { layout: { height: 240 } } });
    });
    assert.deepEqual(list().props.getItemLayout(items, 199), {
      index: 199,
      length: 223, // 114 × 1.5 for the image, 44 for the caption and 8 between rows.
      offset: 8 + 240 + 199 * 223,
    });
  } finally {
    await act(async () => root.unmount());
  }
});

test("selectable tile exposes the checked state and sends its stable photo key", async (context) => {
  const onPick = context.mock.fn();
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(SelectableTile, {
      item: photo, index: 6, width: 114, selection: "checked", disabled: false, onPick,
    }));
  });
  try {
    const tile = root.root.findByProps({ accessibilityRole: "checkbox" });
    assert.deepEqual(tile.props.accessibilityState, { checked: true, disabled: false });
    assert.equal(tile.props.accessibilityLabel, "download.photo 7, gallery.photoCode 007");
    tile.props.onPress();
    assert.deepEqual(onPick.mock.calls[0].arguments, ["id:photo-id"]);
  } finally {
    await act(async () => root.unmount());
  }
});

test("delivery tile forwards the photo and anchors sharing relative to the screen on iPad", async (context) => {
  type Measure = (x: number, y: number, width: number, height: number) => void;
  const container = {
    current: { measureInWindow: (report: Measure) => report(20, 80, 700, 900) } as NativeView,
  };
  const onOpen = context.mock.fn(async () => {});
  const onShare = context.mock.fn(async () => {});
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(createElement(DeliveryTile, {
      item: photo, index: 6, width: 114, disabled: false, sharing: false, container, onOpen, onShare,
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
