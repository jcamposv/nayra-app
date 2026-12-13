import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  type GalleryRow,
  groupBySection,
  hasSections,
  hasTitledGroup,
  headerOffsets,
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

describe("hasTitledGroup", () => {
  it("pide al menos un momento con título", () => {
    assert.equal(hasTitledGroup([]), false);
    assert.equal(hasTitledGroup([{ title: null }]), false);
    assert.equal(hasTitledGroup([{ title: null }, { title: "Fiesta" }]), true);
  });
});

describe("headerOffsets", () => {
  type P = { id: string; sectionId: string | null; h: number };
  const HEADER = 64;
  const heightOf = (row: GalleryRow<P>) => (row.type === "header" ? HEADER : row.photo.h);
  const sections = [
    { id: "s1", title: "Ceremonia", count: 3 },
    { id: "s2", title: "Fiesta", count: 2 },
  ];

  it("reparte como el masonry: columna más baja y cabecera bajo la más alta", () => {
    const photos: P[] = [
      { id: "a", sectionId: "s1", h: 100 }, // col 0 → 100
      { id: "b", sectionId: "s1", h: 300 }, // col 1 → 300
      { id: "c", sectionId: "s1", h: 50 }, // col 0 → 150
      { id: "d", sectionId: "s2", h: 10 },
      { id: "e", sectionId: "s2", h: 10 },
    ];
    const { rows } = groupBySection(photos, sections);
    const offsets = headerOffsets(rows, 2, heightOf);
    assert.equal(offsets.get("s1"), 0);
    // La columna 1 (64 + 300) es la más alta.
    assert.equal(offsets.get("s2"), HEADER + 300);
  });

  it("con una columna suma todo en orden", () => {
    const photos: P[] = [
      { id: "a", sectionId: "s1", h: 100 },
      { id: "b", sectionId: "s2", h: 40 },
      { id: "c", sectionId: null, h: 40 },
    ];
    const { rows } = groupBySection(photos, sections);
    const offsets = headerOffsets(rows, 1, heightOf);
    assert.deepEqual([...offsets.values()], [0, 164, 268]);
  });

  it("en empate elige la primera columna, como FlashList", () => {
    const photos: P[] = [
      { id: "a", sectionId: "s1", h: 100 }, // col 0
      { id: "b", sectionId: "s1", h: 100 }, // col 1
      { id: "c", sectionId: "s1", h: 500 }, // empate 164/164 → col 0
      { id: "d", sectionId: "s2", h: 10 },
    ];
    const { rows } = groupBySection(photos, sections);
    assert.equal(headerOffsets(rows, 2, heightOf).get("s2"), HEADER + 600);
  });
});

describe("normalizeQuery", () => {
  it("recorta espacios y vacíos", () => {
    assert.equal(normalizeQuery("  pastel   playa "), "pastel playa");
    assert.equal(normalizeQuery("   "), null);
    assert.equal(normalizeQuery(""), null);
  });

  it("no parte un emoji al cortar", () => {
    const q = normalizeQuery(`${"a".repeat(79)}😀`);
    assert.equal(q, "a".repeat(79));
    assert.doesNotThrow(() => encodeURIComponent(q ?? ""));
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
