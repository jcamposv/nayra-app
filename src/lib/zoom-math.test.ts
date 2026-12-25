import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clampOffset,
  doubleTapTo,
  fitContain,
  MAX_SCALE,
  panTo,
  pinchTo,
  touchCenter,
  touchSpan,
  type Point,
  type Size,
  type Zoom,
} from "./zoom-math.ts";

const stage = { width: 400, height: 800 };
/** Punto de la foto (desde su centro, sin zoom) que se ve en `screen`. */
const imagePointAt = (zoom: Zoom, screen: Point): Point => ({
  x: (screen.x - zoom.x) / zoom.scale,
  y: (screen.y - zoom.y) / zoom.scale,
});
const near = (actual: Point, expected: Point) => {
  assert.ok(Math.abs(actual.x - expected.x) < 1e-9, `x ${actual.x} ≠ ${expected.x}`);
  assert.ok(Math.abs(actual.y - expected.y) < 1e-9, `y ${actual.y} ≠ ${expected.y}`);
};

describe("fitContain", () => {
  it("ajusta una foto horizontal al ancho y una vertical al alto", () => {
    assert.deepEqual(fitContain(stage, 2), { width: 400, height: 200 });
    assert.deepEqual(fitContain(stage, 0.25), { width: 200, height: 800 });
  });
  it("sin proporción usa el escenario", () => {
    assert.deepEqual(fitContain(stage, null), stage);
  });
});

describe("clampOffset", () => {
  const image = fitContain(stage, 2); // 400 × 200: bandas negras arriba y abajo

  it("foto horizontal: no se arrastra hasta las bandas negras", () => {
    // A 2× mide 800 × 400: sobra en horizontal, aún cabe en vertical.
    assert.deepEqual(clampOffset({ x: 999, y: 999 }, stage, image, 2), { x: 200, y: 0 });
    assert.deepEqual(clampOffset({ x: -999, y: -999 }, stage, image, 2), { x: -200, y: 0 });
  });
  it("foto vertical: el límite sale de la foto, no del escenario", () => {
    const tall = fitContain(stage, 0.25); // 200 × 800
    assert.deepEqual(clampOffset({ x: 999, y: 999 }, stage, tall, 2), { x: 0, y: 400 });
    assert.deepEqual(clampOffset({ x: 9999, y: 9999 }, stage, tall, 4), { x: 200, y: 1200 });
  });
  it("sin zoom queda centrada", () => {
    assert.deepEqual(clampOffset({ x: 50, y: -50 }, stage, image, 1), { x: 0, y: 0 });
  });
});

describe("pinchTo", () => {
  const image = stage;

  it("volver a ampliar una foto ya ampliada y desplazada deja quieto el punto bajo los dedos", () => {
    const start: Zoom = { scale: 2, x: 150, y: -80 };
    const focal = { x: -100, y: 60 };
    const under = imagePointAt(start, focal);
    const next = pinchTo(start, focal, focal, 1.6, stage, image);
    assert.equal(next.scale, 3.2);
    near(imagePointAt(next, focal), under);
  });
  it("si los dedos se mueven, la foto los sigue", () => {
    const start: Zoom = { scale: 2, x: 0, y: 0 };
    const focalStart = { x: 20, y: 30 };
    const focal = { x: 60, y: -10 };
    const next = pinchTo(start, focalStart, focal, 1.5, stage, image);
    near(imagePointAt(next, focal), imagePointAt(start, focalStart));
  });
  it("no pasa del máximo ni baja de 1, y a 1 vuelve al centro", () => {
    const start: Zoom = { scale: 2, x: 150, y: -80 };
    const focal = { x: -100, y: 60 };
    assert.equal(pinchTo(start, focal, focal, 10, stage, image).scale, MAX_SCALE);
    assert.deepEqual(pinchTo(start, focal, focal, 0.1, stage, image), { scale: 1, x: 0, y: 0 });
  });
});

describe("panTo", () => {
  it("mueve la foto con el dedo y se detiene en el borde", () => {
    const start: Zoom = { scale: 2, x: 0, y: 0 };
    assert.deepEqual(panTo(start, { x: 30, y: -40 }, stage, stage), { x: 30, y: -40 });
    assert.deepEqual(panTo(start, { x: 900, y: -900 }, stage, stage), { x: 200, y: -400 });
  });
});

describe("doubleTapTo", () => {
  it("acerca dejando el punto tocado bajo el dedo", () => {
    const point = { x: 40, y: -100 };
    const next = doubleTapTo(point, stage, stage);
    near(imagePointAt(next, point), point);
  });
  it("un toque en la banda negra acerca a la foto, no al negro", () => {
    const image = fitContain(stage, 2); // 400 × 200
    const next = doubleTapTo({ x: 0, y: 350 }, stage, image);
    assert.equal(next.y, 0);
  });
});

describe("pinchTo: nuevo punto de partida al cambiar los dedos", () => {
  const stage: Size = { width: 400, height: 600 };
  const image: Size = { width: 400, height: 300 };
  // La foto ya ampliada y desplazada, y un dedo que vuelve a apoyarse lejos:
  // el punto entre los dedos pasa de (-50, 0) a (36, 10) sin que se muevan.
  const now: Zoom = { scale: 2, x: -40, y: 0 };
  const focal: Point = { x: 36, y: 10 };

  it("con el punto de partida viejo la foto salta", () => {
    const old = pinchTo({ scale: 1, x: 0, y: 0 }, { x: -50, y: 0 }, focal, 2, stage, image);
    assert.notEqual(old.x, now.x);
  });
  it("tomando el estado actual como partida, con los dedos quietos no cambia nada", () => {
    // La escala del gesto es acumulada (2): se compara consigo misma.
    assert.deepEqual(pinchTo(now, focal, focal, 2 / 2, stage, image), now);
  });
  it("y desde ahí sigue a los dedos", () => {
    const next = pinchTo(now, focal, { x: 46, y: 10 }, 2.2 / 2, stage, image);
    assert.ok(Math.abs(next.scale - 2.2) < 1e-9);
    // El punto de la foto bajo los dedos sigue bajo ellos.
    const under = (focal.x - now.x) / now.scale;
    assert.ok(Math.abs((46 - next.x) / next.scale - under) < 1e-9);
  });
});

describe("touchCenter", () => {
  it("da el punto medio entre los dos dedos", () => {
    assert.deepEqual(touchCenter([{ x: 91, y: 402 }, { x: 341, y: 440 }]), { x: 216, y: 421 });
  });
  it("con menos de dos dedos no hay punto medio", () => {
    assert.equal(touchCenter([]), null);
    assert.equal(touchCenter([{ x: 10, y: 10 }]), null);
  });
});

describe("touchSpan", () => {
  it("mide la distancia entre los dos dedos", () => {
    assert.equal(touchSpan([{ x: 70, y: 400 }, { x: 130, y: 400 }]), 60);
    assert.equal(touchSpan([{ x: 0, y: 0 }, { x: 30, y: 40 }]), 50);
  });
  it("con los dedos desplazándose juntos, la escala sale solo de cuánto se abren", () => {
    const start = touchSpan([{ x: 70, y: 400 }, { x: 130, y: 400 }]);
    const end = touchSpan([{ x: 240, y: 400 }, { x: 360, y: 400 }]);
    assert.equal(end / start, 2);
  });
  it("con menos de dos dedos no hay distancia", () => {
    assert.equal(touchSpan([]), 0);
    assert.equal(touchSpan([{ x: 10, y: 10 }]), 0);
  });
});
