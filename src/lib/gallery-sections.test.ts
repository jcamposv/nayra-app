import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  groupBySection,
  hasSections,
  hasTitledGroup,
  JUMP_MAX_FIXES,
  JUMP_MAX_MS,
  jumpStep,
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

describe("jumpStep", () => {
  const base = { moved: false, at: 1000, target: 1000, fixes: 0, elapsedMs: 400 };

  it("espera mientras la lista se mueve", () => {
    assert.equal(jumpStep({ ...base, moved: true, target: 1300 }), "wait");
  });

  it("termina con la cabecera al tope (±1 pt)", () => {
    assert.equal(jumpStep(base), "done");
    assert.equal(jumpStep({ ...base, at: 1000.6 }), "done");
  });

  it("corrige si paró desplazada, por arriba o por abajo", () => {
    assert.equal(jumpStep({ ...base, target: 1276 }), "fix");
    assert.equal(jumpStep({ ...base, target: 800 }), "fix");
  });

  it("no corrige sin fin: la última sección puede no llegar al tope", () => {
    assert.equal(jumpStep({ ...base, target: 1276, fixes: JUMP_MAX_FIXES }), "done");
  });

  it("suelta el salto al pasar el tope de tiempo, aunque se mueva", () => {
    assert.equal(jumpStep({ ...base, moved: true, elapsedMs: JUMP_MAX_MS + 1 }), "done");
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
