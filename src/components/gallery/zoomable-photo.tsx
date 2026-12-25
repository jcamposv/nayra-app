import { useEffect, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import {
  clampOffset,
  doubleTapTo,
  fitContain,
  panTo,
  pinchTo,
  touchCenter,
  touchSpan,
} from "@/lib/zoom-math";

const SNAP_MS = 180;
const DOUBLE_TAP_DELAY_MS = 300;
/**
 * En iOS el pellizco se mide con los dedos reales: la escala sale de la
 * distancia entre ellos y el centro, de su punto medio. Su reconocedor deja
 * la escala fija en 1 cuando los dedos se desplazan mucho más de lo que se
 * abren (lo toma por un arrastre de dos dedos), y la foto no ampliaba aunque
 * los dedos se abrieran al doble. Y cuando un dedo se levanta o se apoya,
 * lleva su centro poco a poco al sitio nuevo: la foto se deslizaba con los
 * dedos quietos.
 */
const SCALE_FROM_TOUCHES = Platform.OS === "ios";
/** Por debajo de esto, al soltar se considera que ya no hay zoom. */
const ZOOMED_FROM = 1.05;

type Props = {
  width: number;
  height: number;
  /** Ancho entre alto de la foto; sin él los límites son los del escenario. */
  ratio: number | null;
  /** Con zoom, un dedo mueve la foto; sin zoom, pasa a la siguiente. */
  zoomed: boolean;
  onZoomChange: (zoomed: boolean) => void;
  children: ReactNode;
};

/**
 * Zoom con dos dedos y doble toque. Solo `transform`: se compone en la GPU.
 * El arrastre de un dedo solo se activa con zoom, así que sin zoom el gesto
 * le queda entero a la lista que pasa de foto.
 *
 * Los gestos se leen sobre la vista de fuera, que no se transforma: así el
 * punto entre los dedos llega en coordenadas de pantalla. Lo que se mueve y
 * se escala es la vista de dentro. La matemática vive en `zoom-math`.
 */
export function ZoomablePhoto({
  width,
  height,
  ratio,
  zoomed,
  onZoomChange,
  children,
}: Props) {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  // Valores al empezar el gesto.
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const focalStartX = useSharedValue(0);
  const focalStartY = useSharedValue(0);
  const twoFingers = useSharedValue(false);
  const tapBlocked = useSharedValue(false);
  const span = useSharedValue(0);
  // Lectura del pellizco en el punto de partida (distancia o escala).
  const readingStart = useSharedValue(1);
  const pointers = useSharedValue(0);
  const centerX = useSharedValue(0);
  const centerY = useSharedValue(0);
  const rebase = useSharedValue(false);

  const stage = { width, height };
  const image = fitContain(stage, ratio);
  const imageWidth = image.width;
  const imageHeight = image.height;

  // El padre quitó el zoom (se pasó a otra foto): vuelve a cero.
  useEffect(() => {
    if (zoomed) return;
    scale.set(withTiming(1, { duration: SNAP_MS }));
    x.set(withTiming(0, { duration: SNAP_MS }));
    y.set(withTiming(0, { duration: SNAP_MS }));
  }, [zoomed, scale, x, y]);

  // Cambió el tamaño de la ventana (iPad): el desplazamiento se vuelve a
  // acotar con los límites nuevos.
  useEffect(() => {
    const offset = clampOffset(
      { x: x.get(), y: y.get() },
      { width, height },
      { width: imageWidth, height: imageHeight },
      scale.get(),
    );
    x.set(offset.x);
    y.set(offset.y);
  }, [width, height, imageWidth, imageHeight, scale, x, y]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      rebase.set(true);
    })
    .onUpdate((event) => {
      // Regla única: cada vez que cambian los dedos, el tamaño y la posición
      // de ese momento pasan a ser el punto de partida, y hasta tenerlo no
      // se mueve nada. Sin esto, al volver a apoyar un dedo la foto saltaría
      // lo que se movió el punto entre los dedos.
      if (event.numberOfPointers !== pointers.get()) {
        pointers.set(event.numberOfPointers);
        rebase.set(true);
      }
      // Con un dedo el centro del gesto es ese dedo: no se aplica.
      if (event.numberOfPointers < 2) return;
      // La escala del gesto es acumulada: se compara con la del punto de
      // partida. En iOS se usa la distancia entre los dedos.
      const reading = SCALE_FROM_TOUCHES ? span.get() : event.scale;
      const focalX = (SCALE_FROM_TOUCHES ? centerX.get() : event.focalX) - width / 2;
      const focalY = (SCALE_FROM_TOUCHES ? centerY.get() : event.focalY) - height / 2;
      if (rebase.get()) {
        // Sin lectura nueva todavía: espera a que los dedos se muevan.
        if (reading <= 0) return;
        rebase.set(false);
        readingStart.set(reading);
        startScale.set(scale.get());
        startX.set(x.get());
        startY.set(y.get());
        focalStartX.set(focalX);
        focalStartY.set(focalY);
        return;
      }
      const next = pinchTo(
        { scale: startScale.get(), x: startX.get(), y: startY.get() },
        { x: focalStartX.get(), y: focalStartY.get() },
        { x: focalX, y: focalY },
        reading / readingStart.get(),
        { width, height },
        { width: imageWidth, height: imageHeight },
      );
      scale.set(next.scale);
      x.set(next.x);
      y.set(next.y);
    })
    .onEnd(() => {
      // Siempre avisa del estado final: el pellizco puede ampliar sin que el
      // gesto de dos dedos haya avisado (se levantó un dedo y se volvió a
      // apoyar), y la pantalla no debe creer que la foto sigue sin ampliar.
      if (scale.get() > ZOOMED_FROM) {
        scheduleOnRN(onZoomChange, true);
        return;
      }
      scale.set(withTiming(1, { duration: SNAP_MS }));
      x.set(withTiming(0, { duration: SNAP_MS }));
      y.set(withTiming(0, { duration: SNAP_MS }));
      scheduleOnRN(onZoomChange, false);
    });

  if (SCALE_FROM_TOUCHES) {
    // En iOS el pellizco sigue vivo mientras quede un dedo, y el número de
    // dedos del gesto no siempre baja al levantar uno: el cambio de dedos se
    // detecta aquí, con los toques. Si no, la escala se calcularía con la
    // distancia nueva contra la vieja y la foto cambiaría de tamaño de golpe.
    // Fuera de la cadena de `Gesture.Pinch()` no se convierten solas en
    // worklets: sin la marca correrían en otro hilo, a destiempo.
    pinch
      .onTouchesDown((event) => {
        "worklet";
        const center = touchCenter(event.allTouches);
        if (!center) return;
        span.set(touchSpan(event.allTouches));
        centerX.set(center.x);
        centerY.set(center.y);
        if (event.numberOfTouches >= 2) rebase.set(true);
      })
      .onTouchesMove((event) => {
        "worklet";
        const center = touchCenter(event.allTouches);
        if (!center) return;
        span.set(touchSpan(event.allTouches));
        centerX.set(center.x);
        centerY.set(center.y);
      })
      .onTouchesUp((event) => {
        "worklet";
        // Con tres dedos, al levantar uno cambia la pareja que se mide.
        if (event.numberOfTouches < 2) return;
        span.set(0);
        rebase.set(true);
      });
  }

  const pan = Gesture.Pan()
    // Un dedo: con dos manda el pinch, que también mueve la foto. Si los dos
    // escribieran el desplazamiento a la vez, la foto temblaría.
    .maxPointers(1)
    // Solo arrastra con zoom, y lo decide aquí con la escala real. Con
    // `enabled(zoomed)` el cambio a veces no llegaba al gesto al quitar el
    // zoom: seguía vivo y le quitaba a la lista el gesto de pasar de foto.
    .manualActivation(true)
    .onTouchesMove((event, manager) => {
      // Activar a mano se salta `maxPointers` en iOS: con dos dedos hay que
      // descartarlo aquí, o competiría con el pellizco.
      const oneFinger = event.numberOfTouches === 1 && !twoFingers.get();
      if (oneFinger && scale.get() > 1) manager.activate();
      else manager.fail();
    })
    .onStart(() => {
      startX.set(x.get());
      startY.set(y.get());
    })
    .onUpdate((event) => {
      // Ya arrastraba y bajó el segundo dedo: desde ahí manda el pellizco.
      if (twoFingers.get()) return;
      const next = panTo(
        { scale: scale.get(), x: startX.get(), y: startY.get() },
        { x: event.translationX, y: event.translationY },
        { width, height },
        { width: imageWidth, height: imageHeight },
      );
      x.set(next.x);
      y.set(next.y);
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    // El valor por defecto (200 ms) deja fuera a quien toca con calma.
    .maxDelay(DOUBLE_TAP_DELAY_MS)
    .onBegin(() => {
      tapBlocked.set(false);
    })
    .onEnd((event, success) => {
      // Dos dedos que bajan uno tras otro cuentan como dos toques (en iOS
      // cada dedo que baja suma uno): eso es un pellizco, no un doble toque.
      if (!success || tapBlocked.get()) return;
      if (scale.get() > 1) {
        scale.set(withTiming(1, { duration: SNAP_MS }));
        x.set(withTiming(0, { duration: SNAP_MS }));
        y.set(withTiming(0, { duration: SNAP_MS }));
        scheduleOnRN(onZoomChange, false);
        return;
      }
      const next = doubleTapTo(
        { x: event.x - width / 2, y: event.y - height / 2 },
        { width, height },
        { width: imageWidth, height: imageHeight },
      );
      scale.set(withTiming(next.scale, { duration: SNAP_MS }));
      x.set(withTiming(next.x, { duration: SNAP_MS }));
      y.set(withTiming(next.y, { duration: SNAP_MS }));
      scheduleOnRN(onZoomChange, true);
    });

  // Dos dedos sobre la foto son siempre del zoom, se muevan como se muevan.
  // El pellizco tarda en activarse (los dedos tienen que separarse un mínimo)
  // y, si entretanto se desplazan en horizontal, la lista se lleva el gesto y
  // cancela el pellizco. Este gesto se activa en cuanto baja el segundo dedo:
  // un gesto activo le quita el toque a la lista. Con un dedo no se activa y
  // la lista pasa de foto como siempre.
  const hold = Gesture.Manual()
    .onTouchesDown((event, manager) => {
      if (event.numberOfTouches < 2) return;
      tapBlocked.set(true);
      if (twoFingers.get()) return;
      twoFingers.set(true);
      manager.activate();
      scheduleOnRN(onZoomChange, true);
    })
    .onTouchesUp((event, manager) => {
      // Sigue activo mientras quede un dedo: si el otro vuelve a apoyarse,
      // la lista sigue quieta y el pellizco puede ampliar.
      if (event.numberOfTouches > 0) return;
      if (twoFingers.get()) manager.end();
      // Con un dedo nunca se activó: se cierra al levantarlo.
      else manager.fail();
    })
    .onFinalize(() => {
      if (!twoFingers.get()) return;
      twoFingers.set(false);
      // Se soltó sin ampliar: la lista vuelve a quedar libre.
      if (scale.get() <= ZOOMED_FROM) scheduleOnRN(onZoomChange, false);
    });

  const animated = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { scale: scale.get() },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(hold, pinch, pan, doubleTap)}>
      <View style={styles.fill} collapsable={false}>
        <Animated.View style={[styles.fill, animated]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
