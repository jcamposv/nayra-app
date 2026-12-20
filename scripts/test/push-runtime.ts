// Puente de React Native y Expo para renderizar Ajustes con node --test.
import { registerHooks } from "node:module";
import "./studio-runtime.ts";

export { Alert, AppState, Linking, Platform, usePathname } from "./studio-runtime.ts";

export const View = "View";
export const Text = "span";
export const ScrollView = "ScrollView";
export const Pressable = "Pressable";
export const ActivityIndicator = "ActivityIndicator";
export const Switch = "Switch";
export const TextInput = "TextInput";
export const StyleSheet = { create: <T>(styles: T) => styles, hairlineWidth: 1 };
export const AccessibilityInfo = { announceForAccessibility() {} };
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0 });
export const router = {};
export const BellRing = () => null;
export const ChevronLeft = () => null;
export const KeyRound = () => null;
export const LogOut = () => null;
export const TimePickerSheet = () => null;
export const PickerButton = () => null;
export const colors = {};
export const fonts = {};
export const fontSize = {};
export const radius = {};
export const spacing = {};
export const serifTracking = () => 0;
export const biometricsAvailable = async () => false;
export const biometricsEnabled = async () => false;
export const authenticate = async () => true;
export const setBiometricsEnabled = async () => {};
export const useBiometricKind = () => "generic";
export const useStudio = () => ({ me: null, signOut() {}, recovery: null, sessionCurrent: () => true });

export default { expoConfig: { version: "1.4.0", extra: { androidPushConfigured: true } } };
export const isDevice = true;
export const setNotificationHandler = () => {};
export const getPermissionsAsync = async () => ({ status: "granted" });
export const setNotificationChannelAsync = async () => {};
export const AndroidImportance = { HIGH: 4 };
export const expoPushToken = "ExponentPushToken[test]";
export const getExpoPushTokenAsync = async () => ({ data: expoPushToken });
export const randomUUID = () => "test-installation";
export const storage = new Map<string, string>();
export const getItemAsync = async (key: string) => storage.get(key) ?? null;
export const setItemAsync = async (key: string, value: string) => { storage.set(key, value); };
export const isStudioConfigured = true;
export const getSupabase = () => ({
  auth: {
    getSession: async () => ({
      data: { session: { access_token: "test-token", user: { id: "photographer" } } },
      error: null,
    }),
  },
});

const adapters = new Set([
  "react-native", "react-native-safe-area-context", "expo-router", "expo-constants",
  "expo-device", "expo-notifications", "expo-crypto", "expo-secure-store", "lucide-react-native",
  "@/components/studio/pickers", "@/lib/studio/biometrics", "@/lib/studio/studio-context",
  "@/lib/studio/supabase", "@/lib/theme",
]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    if (id === "@/lib/i18n") return next("i18next", context);
    if (id === "@/lib/studio/push") {
      return next(new URL("../../src/lib/studio/push.ts", import.meta.url).href, context);
    }
    return next(id, context);
  },
});
