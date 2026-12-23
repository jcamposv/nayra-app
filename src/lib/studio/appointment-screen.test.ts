import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { changes, emptyCache, setCurrency } from "../../../scripts/test/appointment-runtime.ts";

const { default: Screen } = await import("../../app/studio/(app)/appointment/[id].tsx");

test("appointment form keeps the opening currency and blocks edited amounts after a profile change", async () => {
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Screen)); });
  try {
    const price = () => root.root.findAll((node) => node.props.label === "studio.appointment.price")[0];
    assert.equal(price().props.value, "15000");
    await act(async () => price().props.onChangeText("16000"));
    await act(async () => {
      setCurrency("USD");
      root.update(createElement(Screen));
    });
    const save = root.root.findAll((node) => node.props.label === "studio.common.save")[0];
    await act(async () => save.props.onPress());
    assert.equal(changes.length, 0);
    assert.equal(root.root.findAll((node) => node.props.text === "studio.appointment.errors.currencyChanged").length, 1);
  } finally {
    await act(async () => root.unmount());
  }
});

test("a cache miss for an existing appointment renders no editable fields or save action", async () => {
  emptyCache();
  let root!: ReactTestRenderer;
  await act(async () => { root = create(createElement(Screen)); });
  try {
    assert.equal(root.root.findAll((node) => node.props.title === "studio.errors.notFound").length, 1);
    assert.equal(root.root.findAll((node) => ["studio.common.save", "studio.appointment.titleLabel"].includes(node.props.label)).length, 0);
    assert.equal(changes.length, 0);
  } finally {
    await act(async () => root.unmount());
  }
});
