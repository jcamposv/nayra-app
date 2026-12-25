// Monta ViewerPage y ViewerControls en Node: vistas nativas simuladas y el zoom como un simple contenedor.
import { registerHooks } from "node:module";
import { createElement, useEffect, type ReactNode } from "react";
import "./download-grid-runtime.ts";

export const View = "View";
export const Text = "Text";
export const Pressable = "Pressable";
export const ActivityIndicator = "ActivityIndicator";
/** Cada vista de imagen que se monta, con la foto para la que nació. */
export const imageMounts: string[] = [];
export function Image(props: { recyclingKey: string }) {
  const { recyclingKey } = props;
  // Solo al montar: una vista reutilizada para otra foto no vuelve a anotarse.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void imageMounts.push(recyclingKey), []);
  return createElement("Image", props);
}
export const StyleSheet = { create: (styles: unknown) => styles, absoluteFill: {} };
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
export const radius = { sm: 2, pill: 999 };
export const dark = {};
export const colors = {};
export const fonts = {};
export const fontSize = {};
export const useTranslation = () => ({ t: (key: string) => key });
export const ChevronLeft = "ChevronLeft";
export const ChevronRight = "ChevronRight";
export const Heart = "Heart";
/** Tamaño de letra del sistema; cada prueba lo cambia. */
export const display = { fontScale: 1 };
export const useWindowDimensions = () => display;
export const ZoomablePhoto = ({ children }: { children: ReactNode }) => children;

const adapters = new Set([
  "react-native", "expo-image", "react-i18next", "lucide-react-native", "@/lib/theme", "@/components/gallery/zoomable-photo",
]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    return next(id, context);
  },
});
