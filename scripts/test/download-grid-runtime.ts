import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
});

// Monta la lista y las tarjetas reales en Node con vistas nativas y recursos simulados.
export const FlatList = "FlatList";
export const AccessibilityInfo = {
  isScreenReaderEnabled: async () => false,
  addEventListener: (_event: string, _listener: (enabled: boolean) => void) => ({ remove() {} }),
};
export const Platform = { OS: "ios", isPad: true };
export const Pressable = "Pressable";
export const View = "View";
export const Text = "Text";
export const ActivityIndicator = "ActivityIndicator";
export const StyleSheet = { create: (styles: unknown) => styles, hairlineWidth: 1 };
export const Image = "Image";
export const Check = "Check";
export const ExternalLink = "ExternalLink";
export const Share2 = "Share2";
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
export const colors = {};
export const fonts = {};
export const fontSize = {};
const t = (key: string, values?: { number?: number; code?: string }) =>
  values ? `${key} ${values.number ?? values.code}` : key;
export const useTranslation = () => ({ t });

const adapters = new Set([
  "react-native", "expo-image", "lucide-react-native", "react-i18next", "@/lib/theme", "./theme.ts",
]);

registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    if (!id.startsWith("@/")) return next(id, context);
    const source = new URL("../../src/" + id.slice(2), import.meta.url);
    const url = source.href + (existsSync(new URL(source.href + ".ts")) ? ".ts" : ".tsx");
    return { shortCircuit: true, url };
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ESNext,
      },
    });
    return { shortCircuit: true, format: "module", source: outputText };
  },
});
