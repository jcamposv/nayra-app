import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { display } from "../../../scripts/test/viewer-page-runtime.ts";

const { ViewerControls, STACKED_FROM_FONT_SCALE } = await import("./viewer-controls.tsx");
type Props = Parameters<typeof ViewerControls>[0];

async function mountControls(fontScale: number, props: Partial<Props> = {}) {
  display.fontScale = fontScale;
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(
      createElement(ViewerControls, {
        canPrev: true,
        canNext: true,
        favorite: false,
        onPrev: () => {},
        onNext: () => {},
        onFavorite: () => {},
        ...props,
      }),
    );
  });
  const button = (label: string) =>
    root.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  return { root, button };
}

const labels = (parent: ReactTestInstance | null) =>
  (parent?.children ?? []).map((child) =>
    typeof child === "string" ? child : child.props.accessibilityLabel,
  );
const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(3).filter(Boolean));

test("con letra normal, la favorita va en la misma fila, entre anterior y siguiente", async () => {
  const controls = await mountControls(1);
  try {
    const heart = controls.button("gallery.select");
    assert.deepEqual(labels(heart.parent), ["gallery.prev", "gallery.select", "gallery.next"]);
    const style = flat(heart.props.style({ pressed: false }));
    assert.equal(style.flexDirection, "row");
    assert.equal(style.flex, 1);
  } finally {
    await act(async () => controls.root.unmount());
  }
});

test("con letra muy grande, la favorita ocupa su propia fila a todo el ancho y pasar queda debajo", async () => {
  const controls = await mountControls(STACKED_FROM_FONT_SCALE, { favorite: true });
  try {
    const heart = controls.button("gallery.unselect");
    const prev = controls.button("gallery.prev");
    // Con `ok` y no `equal`: si falla, no imprime el árbol entero.
    // El corazón ya no comparte fila con los botones de pasar.
    assert.ok(heart.parent !== prev.parent);
    assert.deepEqual(labels(prev.parent), ["gallery.prev", "gallery.next"]);
    assert.ok(heart.parent === prev.parent?.parent);
    // Sin fila ni ancho repartido: el disco queda encima de la etiqueta.
    const style = flat(heart.props.style({ pressed: false }));
    assert.equal(style.flexDirection, undefined);
    assert.equal(style.flex, undefined);
    assert.equal(heart.props.accessibilityState.selected, true);
  } finally {
    await act(async () => controls.root.unmount());
  }
});

test("sin corazón (selección enviada), la fila de pasar no cambia aunque la letra sea muy grande", async () => {
  const controls = await mountControls(3, { favorite: null, canNext: false });
  try {
    const prev = controls.button("gallery.prev");
    assert.equal(prev.parent?.children.length, 3);
    assert.equal(controls.root.root.findAllByProps({ accessibilityLabel: "gallery.select" }).length, 0);
    assert.equal(controls.button("gallery.next").props.disabled, true);
  } finally {
    await act(async () => controls.root.unmount());
  }
});
