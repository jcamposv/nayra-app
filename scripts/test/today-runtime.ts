// Adaptadores para montar la tarjeta real en node --test sin módulos nativos.
import "./studio-runtime.ts";
import { registerHooks } from "node:module";
import { createContext, createElement, type ReactNode } from "react";

export const View = "View";
export const ActivityIndicator = "ActivityIndicator";
export const Text = "Text";
export const Pressable = "Pressable";
export const StyleSheet = { create: <T>(value: T) => value, hairlineWidth: 1 };
export const colors = {};
export const fonts = {};
export const fontSize = {};
export const spacing = {};
export const radius = {};
export const router = { push: (_destination: unknown) => {} };
export const Linking = { openURL: async (_url: string) => {} };
export const studioAlert = () => {};
export const useTranslation = () => ({
  t: (key: string, values?: Record<string, string>) => [key, values?.date, values?.amount].filter(Boolean).join(" "),
  i18n: { language: "en-US" },
});
export const Section = ({ children }: { children: ReactNode }) => createElement("Section", null, children);
export const Notice = (props: { text: string; announce?: boolean }) => createElement("Notice", props, props.text);

const adapters = new Set([
  "react-native", "expo-router", "react-i18next", "@/lib/theme",
  "@/components/studio/ui", "@/lib/studio/studio-alert", "@/lib/i18n",
]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    return next(id, context);
  },
});

export default { language: "en-US" };

// La pantalla de Galerías usa sus hooks y su cabecera reales. Los adaptadores
// sustituyen solamente la red, la sesión y la lista nativa.
export const galleryScreen = {
  today: {
    day: "2026-12-23", state: undefined as import("../../src/lib/studio/today.ts").TodayState | undefined,
    loading: true, refresh: () => {}, active: true, key: "owner:studio",
  },
};
const studio = { user: { id: "owner" }, studio: { id: "studio", name: "Estudio de prueba", timezone: "America/Costa_Rica" } };
const sessionCurrent = () => true;
export { AppState } from "./studio-runtime.ts";
export const StudioContentVisible = createContext(true);
export const useIsFocused = () => true;
export const todayApi = { load: async (): Promise<import("../../src/lib/studio/today.ts").TodayState> => ({ kind: "hidden" }) };
export const getToday = () => todayApi.load();
export const useToday = () => galleryScreen.today;
export const useStudio = () => ({ me: studio, sessionCurrent });
export const useFocusEffect = (_effect: () => void) => {};
export const useErrorText = () => () => "error";
export const useRetryOnRecovery = () => {};
export const getPushStatus = async () => "granted";
export const pushInviteSeen = async () => true;
export const dismissPushInvite = async () => {};
export const enablePush = async () => "granted";
export const listGalleries = async () => ({ galleries: [{ id: "g1", title: "Galería lista" }], nextCursor: null });
export const GalleryRow = ({ gallery }: { gallery: { title: string } }) => createElement("GalleryRow", null, gallery.title);
export const Button = "Button";
export const RefreshControl = "RefreshControl";
export const ScreenHeader = "ScreenHeader";
export const LoadingState = "LoadingState";
export const MessageState = "MessageState";

export function FlashList({ data, ListHeaderComponent, ListEmptyComponent, renderItem, onScroll }: {
  data: { id: string; title: string }[];
  ListHeaderComponent: ReactNode;
  ListEmptyComponent: ReactNode;
  renderItem: (props: { item: { id: string; title: string } }) => ReactNode;
  onScroll: (event: unknown) => void;
}) {
  return createElement("FlashList", { onScroll }, ListHeaderComponent, data.length
    ? data.map((item) => createElement("Row", { key: item.id }, renderItem({ item })))
    : ListEmptyComponent);
}

for (const adapter of [
  "@/api/studio", "@/components/studio/studio-modal", "@/lib/studio/use-today", "@/lib/studio/studio-context",
  "@/lib/studio/use-resource", "@/lib/studio/push", "@/components/studio/gallery-row",
  "@/components/button", "@shopify/flash-list",
]) adapters.add(adapter);
