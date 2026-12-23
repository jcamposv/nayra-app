// Adaptadores para montar la tarjeta real en node --test sin módulos nativos.
import "./studio-runtime.ts";
import { registerHooks } from "node:module";
import { createElement, type ReactNode } from "react";

export const View = "View";
export const ActivityIndicator = "ActivityIndicator";
export const Text = "Text";
export const Pressable = "Pressable";
export const StyleSheet = { create: <T>(value: T) => value, hairlineWidth: 1 };
export const colors = {};
export const fonts = {};
export const fontSize = {};
export const spacing = {};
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
