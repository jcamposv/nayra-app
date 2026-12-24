// Adaptadores para montar la pantalla del plan real en node --test.
import "./studio-runtime.ts";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

export const View = "View";
export const Text = "Text";
export const ScrollView = "ScrollView";
export const SafeAreaView = "SafeAreaView";
export const Button = "Button";
export const Logo = "Logo";
export const StyleSheet = { create: <T>(value: T) => value };
export const colors = {};
export const fonts = {};
export const fontSize = {};
export const spacing = {};
export const serifTracking = () => 0;
export const API_BASE = "https://studio.example.test";

export const screen = {
  platform: "ios",
  language: "es",
  me: null as unknown,
  announced: [] as string[],
  opened: [] as string[],
  reloads: 0,
};
export const Platform = {
  get OS() {
    return screen.platform;
  },
};
export const AccessibilityInfo = {
  announceForAccessibility: (text: string) => void screen.announced.push(text),
};
export const openBrowserAsync = async (url: string) => void screen.opened.push(url);
export const useStudio = () => ({
  me: screen.me,
  reload: async () => void (screen.reloads += 1),
  signOut: async () => {},
});

/** Los textos de verdad, para comprobar lo que lee el fotógrafo. */
export const useTranslation = () => ({
  t: (key: string) => {
    const url = new URL(`../../src/locales/${screen.language}/translation.json`, import.meta.url);
    return key.split(".").reduce((tree, part) => tree[part], JSON.parse(readFileSync(url, "utf8")));
  },
});

const adapters = new Set([
  "react-native", "react-native-safe-area-context", "expo-web-browser", "react-i18next",
  "@/api/studio", "@/components/button", "@/components/logo", "@/lib/studio/studio-context", "@/lib/theme",
]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    return next(id, context);
  },
});
