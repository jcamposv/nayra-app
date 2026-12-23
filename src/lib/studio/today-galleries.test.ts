import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { galleryScreen } from "../../../scripts/test/today-runtime.ts";

const { default: StudioGalleriesScreen } = await import("../../app/studio/(app)/(tabs)/index.tsx");

test("Gallery rows render while Today is pending and stay in place when unlocking below the top", async () => {
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(StudioGalleriesScreen)); });
  try {
    const tree = () => JSON.stringify(root.toJSON());
    assert.match(tree(), /Galería lista/);
    assert.match(tree(), /progressbar/);
    const scroll = (y: number) => root.root.findAll((node) => String(node.type) === "FlashList")[0]
      .props.onScroll({ nativeEvent: { contentOffset: { y } } });
    await act(async () => scroll(100));
    await act(async () => {
      galleryScreen.today = { ...galleryScreen.today, active: false };
      root.update(createElement(StudioGalleriesScreen));
    });
    const locked = tree();
    await act(async () => {
      galleryScreen.today = { ...galleryScreen.today, active: true, state: { kind: "hidden" } };
      root.update(createElement(StudioGalleriesScreen));
    });
    assert.match(tree(), /Galería lista/);
    // El indicador puede parar, pero el mismo bloque conserva su altura.
    const reserved = () => root.root.findAll((node) => node.props.style?.height === 112).length;
    assert.match(locked, /"height":112/);
    assert.ok(reserved() > 0);
    await act(async () => scroll(0));
    assert.equal(reserved(), 0);
    assert.match(tree(), /Galería lista/);
  } finally {
    await act(async () => root.unmount());
  }
});

test("first activation below the top does not insert a skeleton over the rendered galleries", async () => {
  galleryScreen.today = { ...galleryScreen.today, active: false, state: undefined };
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(StudioGalleriesScreen)); });
  try {
    const tree = () => JSON.stringify(root.toJSON());
    assert.match(tree(), /Galería lista/);
    const list = () => root.root.findAll((node) => String(node.type) === "FlashList")[0];
    await act(async () => list().props.onScroll({ nativeEvent: { contentOffset: { y: 100 } } }));
    const before = tree();
    await act(async () => {
      galleryScreen.today = { ...galleryScreen.today, active: true };
      root.update(createElement(StudioGalleriesScreen));
    });
    assert.equal(tree(), before);
    await act(async () => list().props.onScroll({ nativeEvent: { contentOffset: { y: 0 } } }));
    assert.match(tree(), /progressbar/);
  } finally {
    await act(async () => root.unmount());
  }
});
