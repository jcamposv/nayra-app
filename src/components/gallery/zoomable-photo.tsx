import { useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const SNAP_MS = 180;
const DOUBLE_TAP_DELAY_MS = 300;

type Props = {
  width: number;
  height: number;
  /** Con zoom, un dedo mueve la foto; sin zoom, pasa a la siguiente. */
  zoomed: boolean;
  onZoomChange: (zoomed: boolean) => void;
  children: ReactNode;
};

/**
 * Zoom con dos dedos y doble toque. Solo `transform`: se compone en la GPU.
 * El arrastre de un dedo solo se activa con zoom, así que sin zoom el gesto
 * le queda entero a la lista que pasa de foto.
 */
export function ZoomablePhoto({
  width,
  height,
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

  // El padre quitó el zoom (se pasó a otra foto): vuelve a cero.
  useEffect(() => {
    if (zoomed) return;
    scale.set(withTiming(1, { duration: SNAP_MS }));
    x.set(withTiming(0, { duration: SNAP_MS }));
    y.set(withTiming(0, { duration: SNAP_MS }));
  }, [zoomed, scale, x, y]);

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.set(scale.get());
      startX.set(x.get());
      startY.set(y.get());
      // Desde ya: la lista no debe moverse mientras se hace zoom.
      scheduleOnRN(onZoomChange, true);
    })
    .onUpdate((event) => {
      const next = Math.min(MAX_SCALE, Math.max(1, startScale.get() * event.scale));
      // El punto entre los dedos se queda quieto bajo ellos.
      const focalX = event.focalX - width / 2;
      const focalY = event.focalY - height / 2;
      const ratio = next / startScale.get();
      const limitX = (width * (next - 1)) / 2;
      const limitY = (height * (next - 1)) / 2;
      scale.set(next);
      x.set(Math.min(limitX, Math.max(-limitX, focalX - (focalX - startX.get()) * ratio)));
      y.set(Math.min(limitY, Math.max(-limitY, focalY - (focalY - startY.get()) * ratio)));
    })
    .onEnd(() => {
      if (scale.get() > 1.05) return;
      scale.set(withTiming(1, { duration: SNAP_MS }));
      x.set(withTiming(0, { duration: SNAP_MS }));
      y.set(withTiming(0, { duration: SNAP_MS }));
      scheduleOnRN(onZoomChange, false);
    });

  const pan = Gesture.Pan()
    .enabled(zoomed)
    .onStart(() => {
      startX.set(x.get());
      startY.set(y.get());
    })
    .onUpdate((event) => {
      const limitX = (width * (scale.get() - 1)) / 2;
      const limitY = (height * (scale.get() - 1)) / 2;
      x.set(Math.min(limitX, Math.max(-limitX, startX.get() + event.translationX)));
      y.set(Math.min(limitY, Math.max(-limitY, startY.get() + event.translationY)));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    // El valor por defecto (200 ms) deja fuera a quien toca con calma.
    .maxDelay(DOUBLE_TAP_DELAY_MS)
    .onEnd((event, success) => {
      if (!success) return;
      if (scale.get() > 1) {
        scale.set(withTiming(1, { duration: SNAP_MS }));
        x.set(withTiming(0, { duration: SNAP_MS }));
        y.set(withTiming(0, { duration: SNAP_MS }));
        scheduleOnRN(onZoomChange, false);
        return;
      }
      // Acerca hacia donde se tocó.
      const limitX = (width * (DOUBLE_TAP_SCALE - 1)) / 2;
      const limitY = (height * (DOUBLE_TAP_SCALE - 1)) / 2;
      const toX = (event.x - width / 2) * (1 - DOUBLE_TAP_SCALE);
      const toY = (event.y - height / 2) * (1 - DOUBLE_TAP_SCALE);
      scale.set(withTiming(DOUBLE_TAP_SCALE, { duration: SNAP_MS }));
      x.set(withTiming(Math.min(limitX, Math.max(-limitX, toX)), { duration: SNAP_MS }));
      y.set(withTiming(Math.min(limitY, Math.max(-limitY, toY)), { duration: SNAP_MS }));
      scheduleOnRN(onZoomChange, true);
    });

  const animated = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { scale: scale.get() },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <Animated.View style={[styles.fill, animated]}>{children}</Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
