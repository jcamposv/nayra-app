import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import "../../scripts/test/today-runtime.ts";

const { Button } = await import("./button.tsx");

test("el tope de la letra llega a la etiqueta, y sin pedirlo no hay tope", async () => {
  for (const limit of [2.5, undefined]) {
    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(createElement(Button, { label: "Comprobar acceso", onPress: () => {}, maxFontSizeMultiplier: limit }));
    });
    const [label] = root.root.findAll((node) => String(node.type) === "Text");
    assert.equal(label.props.maxFontSizeMultiplier, limit);
    await act(async () => root.unmount());
  }
});
