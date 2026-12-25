// Monta ViewerPage en Node: vistas nativas simuladas y el zoom como un simple contenedor.
import { registerHooks } from "node:module";
import type { ReactNode } from "react";
import "./download-grid-runtime.ts";

export const View = "View";
export const Text = "Text";
export const Pressable = "Pressable";
export const ActivityIndicator = "ActivityIndicator";
export const Image = "Image";
export const StyleSheet = { create: (styles: unknown) => styles, absoluteFill: {} };
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
export const radius = { sm: 2 };
export const dark = {};
export const fonts = {};
export const fontSize = {};
export const useTranslation = () => ({ t: (key: string) => key });
export const ZoomablePhoto = ({ children }: { children: ReactNode }) => children;

const adapters = new Set([
  "react-native", "expo-image", "react-i18next", "@/lib/theme", "@/components/gallery/zoomable-photo",
]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    return next(id, context);
  },
});
