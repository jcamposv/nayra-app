import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { agendaDestinations, changes, emptyCache, setCurrency, setPriceFixture, setTodayRoute } from "../../../scripts/test/appointment-runtime.ts";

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

for (const [startsAt, zone, expected] of [
  ["2026-12-24T05:30:00Z", "America/Mexico_City", "2026-12-23"],
  ["2026-12-31T11:30:00Z", "Pacific/Kiritimati", "2027-01-01"],
  ["invalid", "America/Mexico_City", undefined],
] as const) {
  test(`Agenda fallback uses the studio day for ${startsAt}`, async () => {
    setTodayRoute(startsAt, zone);
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(Screen)); });
    try {
      const fallback = root.root.findAll((node) => node.props.actionLabel === "studio.today.openAgenda")[0];
      fallback.props.onAction();
      assert.deepEqual(agendaDestinations.at(-1), {
        pathname: "/studio/agenda", params: { date: expected, view: "day" },
      });
    } finally {
      await act(async () => root.unmount());
    }
  });
}

for (const [languageTag, separator] of [
  ["es-CL", ","], ["es-ES", ","], ["pt-BR", ","], ["es-MX", "."], ["en-US", "."],
]) {
  test(`the appointment's price matches the decimal keyboard in ${languageTag}`, async () => {
    setPriceFixture("USD", languageTag, separator);
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(Screen)); });
    try {
      const price = root.root.findAll((node) => node.props.label === "studio.appointment.price")[0];
      assert.equal(price.props.value, `1500${separator}50`);
      const save = root.root.findAll((node) => node.props.label === "studio.common.save")[0];
      await act(async () => save.props.onPress());
      assert.equal(changes.length, 0);
    } finally {
      await act(async () => root.unmount());
    }
  });
}

test("CLP and PYG prices still seed without decimals or thousands separators", async () => {
  for (const currency of ["CLP", "PYG"]) {
    setPriceFixture(currency, "es-CL", ",");
    let root!: ReactTestRenderer;
    await act(async () => { root = create(createElement(Screen)); });
    try {
      const price = root.root.findAll((node) => node.props.label === "studio.appointment.price")[0];
      assert.equal(price.props.value, "150050");
    } finally {
      await act(async () => root.unmount());
    }
  }
});
