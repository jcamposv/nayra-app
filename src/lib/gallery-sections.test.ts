import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  groupBySection,
  hasSections,
  normalizeQuery,
  photosMatching,
  SEARCH_MAX_LENGTH,
  UNSECTIONED,
} from "./gallery-sections.ts";

const photo = (id: string, sectionId: string | null = null) => ({ id, sectionId });

describe("groupBySection", () => {
  const sections = [
    { id: "s1", title: "Ceremonia", count: 2 },
    { id: "s2", title: "Fiesta", count: 1 },
  ];

  it("ordena por sección y conserva el orden del manifiesto dentro de cada una", () => {
    const photos = [photo("a", "s2"), photo("b", "s1"), photo("c", "s1")];
    const { rows, groups } = groupBySection(photos, sections);
    assert.deepEqual(
      rows.map((r) => r.key),
      ["h:s1", "b", "c", "h:s2", "a"],
    );
    assert.deepEqual(groups, [
      { sectionId: "s1", title: "Ceremonia", count: 2, index: 0 },
      { sectionId: "s2", title: "Fiesta", count: 1, index: 3 },
    ]);
  });

  it("deja las fotos sin sección (o de una sección desconocida) al final, sin título", () => {
    const photos = [photo("a"), photo("b", "s1"), photo("c", "gone")];
    const { rows, groups } = groupBySection(photos, sections);
    assert.deepEqual(rows.map((r) => r.key), ["h:s1", "b", `h:${UNSECTIONED}`, "a", "c"]);
    assert.equal(groups.at(-1)?.title, null);
    assert.equal(groups.at(-1)?.count, 2);
  });

  it("no pinta secciones vacías", () => {
    const { groups } = groupBySection([photo("a", "s2")], sections);
    assert.deepEqual(groups.map((g) => g.sectionId), ["s2"]);
  });

  it("sin fotos no hay filas", () => {
    assert.deepEqual(groupBySection([], sections), { rows: [], groups: [] });
  });
});

describe("hasSections", () => {
  it("solo con secciones publicadas", () => {
    assert.equal(hasSections(undefined), false);
    assert.equal(hasSections([]), false);
    assert.equal(hasSections([{ id: "s", title: "x", count: 1 }]), true);
  });
});

describe("normalizeQuery", () => {
  it("recorta espacios y vacíos", () => {
    assert.equal(normalizeQuery("  pastel   playa "), "pastel playa");
    assert.equal(normalizeQuery("   "), null);
    assert.equal(normalizeQuery(""), null);
  });

  it("respeta el tope del endpoint", () => {
    const q = normalizeQuery("a".repeat(200));
    assert.equal(q?.length, SEARCH_MAX_LENGTH);
  });
});

describe("photosMatching", () => {
  it("conserva el orden de la galería e ignora ids desconocidos", () => {
    const photos = [photo("a"), photo("b"), photo("c")];
    assert.deepEqual(
      photosMatching(photos, ["c", "x", "a"]).map((p) => p.id),
      ["a", "c"],
    );
    assert.deepEqual(photosMatching(photos, []), []);
  });
});
