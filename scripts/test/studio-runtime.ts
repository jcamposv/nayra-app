// Adaptadores de dispositivo para montar los proveedores reales en node --test.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import type { SupabaseClient } from "@supabase/supabase-js";
import ts from "typescript";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 1, // En las pruebas el desbloqueo se dispara manualmente.
  cancelAnimationFrame: () => {},
});
process.env.EXPO_PUBLIC_API_URL = "https://studio.example.test";

const listeners = new Set<(state: string) => void>();
export const device = {
  path: "/studio/settings",
  client: null as SupabaseClient | null,
  network: (_state: { isConnected: boolean }) => {},
  accept: (): void => { throw new Error("No hay alerta"); },
  enabled: true,
  unregister: async () => {},
  setMode: async (_mode: string) => {},
  appState(state: string) {
    AppState.currentState = state;
    listeners.forEach((listener) => listener(state));
  },
};
export const AppState = {
  currentState: "active",
  addEventListener(_event: string, listener: (state: string) => void) {
    listeners.add(listener);
    return { remove() { listeners.delete(listener); } };
  },
};
export const Platform = { OS: "android" };
const links = new Set<() => void>();
export const Linking = {
  addEventListener(_event: "url", listener: () => void) {
    links.add(listener);
    return { remove() { links.delete(listener); } };
  },
  open() { links.forEach((listener) => listener()); },
};
export const Alert = {
  alert(_title: string, _message: string, buttons: { onPress: () => void }[]) {
    device.accept = buttons[1].onPress;
  },
};
export const usePathname = () => device.path;
export const biometricsEnabled = async () => device.enabled;
export const subscribeToBiometricPreference = () => () => {};
export const authenticate = async () => true;
export const isStudioConfigured = true;
export const getSupabase = () => device.client;
export const syncPushDevice = async () => {};
export const unregisterPushDevice = () => device.unregister();
export const setMode = (mode: string) => device.setMode(mode);
export default { t: (key: string) => key };
export const getNetworkStateAsync = async () => ({});
export function addNetworkStateListener(listener: typeof device.network) {
  device.network = listener;
  return { remove() { device.network = () => {}; } };
}

const adapters = new Set([
  "react-native", "expo-network", "expo-router", "@/lib/studio/supabase",
  "@/lib/studio/push", "@/lib/studio/biometrics", "@/lib/mode", "@/lib/i18n",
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
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { shortCircuit: true, format: "module", source: outputText };
  },
});
