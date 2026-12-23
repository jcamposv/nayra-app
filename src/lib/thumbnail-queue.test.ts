import assert from "node:assert/strict";
import { test } from "node:test";
import { queueThumbnailIds } from "./thumbnail-queue.ts";

test("un desplazamiento largo conserva las fotos del destino dentro del límite del servidor", () => {
  const pending = new Set<string>();
  for (let start = 0; start < 600; start += 3) {
    queueThumbnailIds(pending, Array.from({ length: 3 }, (_, offset) => String(start + offset)), 100);
  }
  assert.deepEqual([...pending], Array.from({ length: 100 }, (_, offset) => String(500 + offset)));
});

test("al volver a una fila, sus miniaturas recuperan la prioridad sin duplicarse", () => {
  const pending = new Set(["a", "b", "c"]);
  queueThumbnailIds(pending, ["a", "d"], 3);
  assert.deepEqual([...pending], ["c", "a", "d"]);
});
