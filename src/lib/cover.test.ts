import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  COVER_RENEW_MARGIN_MS,
  coverCacheKey,
  favoritesOn,
  isCoverExpired,
  isListStale,
  mergeCoverUrls,
  nextCover,
  sameCover,
  STUDIO_LIST_TTL_MS,
} from "./cover.ts";

describe("coverCacheKey", () => {
  it("quita la firma para que una URL nueva reuse la caché", () => {
    const a = "https://r2.example/s1/g1/p1/grid.webp?X-Amz-Signature=aaa&X-Amz-Date=1";
    const b = "https://r2.example/s1/g1/p1/grid.webp?X-Amz-Signature=bbb&X-Amz-Date=2";
    assert.equal(coverCacheKey(a), coverCacheKey(b));
    assert.equal(coverCacheKey(a), "https://r2.example/s1/g1/p1/grid.webp");
  });

  it("distingue objetos distintos (otra foto u otra marca)", () => {
    assert.notEqual(
      coverCacheKey("https://r2.example/g1/p1/grid.webp?sig=1"),
      coverCacheKey("https://r2.example/g1/p1/grid-wm.webp?sig=1"),
    );
  });

  it("deja igual una URL sin query", () => {
    assert.equal(coverCacheKey("https://r2.example/a.webp"), "https://r2.example/a.webp");
  });
});

describe("isCoverExpired", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");

  it("vigente si falta más que el margen", () => {
    const expiresAt = new Date(now + COVER_RENEW_MARGIN_MS + 1000).toISOString();
    assert.equal(isCoverExpired({ expiresAt }, now), false);
  });

  it("caducada dentro del margen o ya vencida", () => {
    assert.equal(isCoverExpired({ expiresAt: new Date(now + 60_000).toISOString() }, now), true);
    assert.equal(isCoverExpired({ expiresAt: new Date(now - 1).toISOString() }, now), true);
  });

  it("una fecha ilegible cuenta como caducada", () => {
    assert.equal(isCoverExpired({ expiresAt: "nope" }, now), true);
  });
});

describe("isListStale", () => {
  it("re-pide la lista del fotógrafo pasada la vigencia de sus firmas", () => {
    assert.equal(isListStale(0, STUDIO_LIST_TTL_MS - 1), false);
    assert.equal(isListStale(0, STUDIO_LIST_TTL_MS), true);
  });
});

describe("nextCover", () => {
  const prev = { id: "p1", url: "https://r2/a?s=1", expiresAt: "2026-12-09T12:00:00Z" };

  it("sin el campo (backend anterior) conserva la que había", () => {
    assert.equal(nextCover(prev, undefined), prev);
    assert.equal(nextCover(undefined, undefined), undefined);
  });

  it("null del servidor borra la portada", () => {
    assert.equal(nextCover(prev, null), null);
  });

  it("guarda solo id, url y expiresAt", () => {
    const incoming = { ...prev, url: "https://r2/a?s=2", code: "014" };
    assert.deepEqual(nextCover(prev, incoming), {
      id: "p1",
      url: "https://r2/a?s=2",
      expiresAt: prev.expiresAt,
    });
  });
});

describe("sameCover", () => {
  const a = { id: "p1", url: "https://r2/a?s=1", expiresAt: "x" };

  it("igual si la URL firmada no cambió", () => {
    assert.equal(sameCover(a, { ...a }), true);
    assert.equal(sameCover(null, null), true);
    assert.equal(sameCover(undefined, undefined), true);
  });

  it("distinta con otra firma o al pasar de nada a algo", () => {
    assert.equal(sameCover(a, { ...a, url: "https://r2/a?s=2" }), false);
    assert.equal(sameCover(undefined, null), false);
    assert.equal(sameCover(null, a), false);
  });
});

describe("mergeCoverUrls", () => {
  const a = { id: "a", title: "A", coverUrl: "https://r2/a?s=1" };
  const b = { id: "b", title: "B", coverUrl: null };
  const c = { id: "c", title: "C", coverUrl: "https://r2/c?s=1" };

  it("cambia solo la URL y conserva orden, campos e identidad del resto", () => {
    const next = mergeCoverUrls([a, b, c], [{ id: "a", coverUrl: "https://r2/a?s=2" }]);
    assert.deepEqual(next.map((g) => g.id), ["a", "b", "c"]);
    assert.equal(next[0].coverUrl, "https://r2/a?s=2");
    assert.equal(next[0].title, "A");
    assert.equal(next[1], b);
    assert.equal(next[2], c);
  });

  it("ignora galerías que no están cargadas y no añade filas", () => {
    const next = mergeCoverUrls([a], [{ id: "z", coverUrl: "https://r2/z" }]);
    assert.equal(next.length, 1);
  });

  it("devuelve la misma lista si nada cambió o el backend no envía el campo", () => {
    const items = [a, b];
    assert.equal(mergeCoverUrls(items, [{ id: "a", coverUrl: a.coverUrl }]), items);
    assert.equal(mergeCoverUrls(items, [{ id: "a" }]), items);
  });

  it("aplica null cuando la galería se queda sin portada", () => {
    assert.equal(mergeCoverUrls([a], [{ id: "a", coverUrl: null }])[0].coverUrl, null);
  });
});

describe("favoritesOn", () => {
  it("solo se apagan con false explícito", () => {
    assert.equal(favoritesOn({}), true);
    assert.equal(favoritesOn({ favoritesEnabled: true }), true);
    assert.equal(favoritesOn({ favoritesEnabled: false }), false);
  });
});
