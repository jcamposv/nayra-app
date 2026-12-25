/**
 * Matemática del zoom del visor, sin React ni gestos: se prueba con Node.
 * Las funciones llevan `"worklet"` porque los gestos las llaman en el hilo de
 * la interfaz.
 *
 * Coordenadas: todo punto y todo desplazamiento se mide desde el centro del
 * escenario (el hueco donde se ve la foto), en puntos de pantalla.
 */

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Zoom = Point & { scale: number };

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;

function clamp(value: number, min: number, max: number): number {
  "worklet";
  // `+ 0`: nunca devuelve -0.
  return Math.min(max, Math.max(min, value)) + 0;
}

export function clampScale(scale: number): number {
  "worklet";
  return clamp(scale, MIN_SCALE, MAX_SCALE);
}

/**
 * Tamaño con que se ve la foto ajustada al escenario (`contentFit="contain"`).
 * Sin proporción conocida se toma el escenario entero.
 */
export function fitContain(stage: Size, ratio: number | null): Size {
  "worklet";
  if (!ratio || stage.width <= 0 || stage.height <= 0) return stage;
  return stage.width / stage.height > ratio
    ? { width: stage.height * ratio, height: stage.height }
    : { width: stage.width, height: stage.width / ratio };
}

/**
 * Deja el desplazamiento dentro de la foto: nunca se arrastra hasta las
 * bandas negras. En el eje donde la foto ampliada aún cabe, queda centrada.
 */
export function clampOffset(offset: Point, stage: Size, image: Size, scale: number): Point {
  "worklet";
  const limitX = Math.max(0, (image.width * scale - stage.width) / 2);
  const limitY = Math.max(0, (image.height * scale - stage.height) / 2);
  return {
    x: clamp(offset.x, -limitX, limitX),
    y: clamp(offset.y, -limitY, limitY),
  };
}

/**
 * Zoom con dos dedos. El punto de la foto que estaba bajo los dedos al
 * empezar (`focalStart`) sigue bajo ellos (`focal`), también si se mueven:
 * el pinch es la única fuente del desplazamiento mientras dura.
 */
export function pinchTo(
  start: Zoom,
  focalStart: Point,
  focal: Point,
  pinchScale: number,
  stage: Size,
  image: Size,
): Zoom {
  "worklet";
  const scale = clampScale(start.scale * pinchScale);
  const ratio = scale / start.scale;
  const offset = clampOffset(
    {
      x: focal.x - (focalStart.x - start.x) * ratio,
      y: focal.y - (focalStart.y - start.y) * ratio,
    },
    stage,
    image,
    scale,
  );
  return { scale, x: offset.x, y: offset.y };
}

/** Distancia entre los dos primeros dedos; 0 si hay menos de dos. */
export function touchSpan(touches: readonly Point[]): number {
  "worklet";
  const [a, b] = touches;
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Punto medio entre los dos primeros dedos; `null` si hay menos de dos. */
export function touchCenter(touches: readonly Point[]): Point | null {
  "worklet";
  const [a, b] = touches;
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Arrastre de un dedo con zoom. */
export function panTo(start: Zoom, translation: Point, stage: Size, image: Size): Point {
  "worklet";
  return clampOffset(
    { x: start.x + translation.x, y: start.y + translation.y },
    stage,
    image,
    start.scale,
  );
}

/** Doble toque sin zoom: acerca hacia donde se tocó, sin salirse de la foto. */
export function doubleTapTo(point: Point, stage: Size, image: Size): Zoom {
  "worklet";
  const scale = DOUBLE_TAP_SCALE;
  const offset = clampOffset(
    { x: point.x * (1 - scale), y: point.y * (1 - scale) },
    stage,
    image,
    scale,
  );
  return { scale, x: offset.x, y: offset.y };
}
