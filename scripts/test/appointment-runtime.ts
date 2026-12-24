import { registerHooks } from "node:module";
import "./studio-runtime.ts";
import type { Appointment, Me } from "../../src/api/studio.ts";

const id = "appt-1";
const appointment = {
  id, title: "Retratos", startsAt: "2026-12-23T16:00:00Z", endsAt: "2026-12-23T17:00:00Z",
  status: "scheduled", mapsUrl: null, priceCents: 15000, paidCents: 2500,
  clientName: null, clientEmail: null, clientPhone: null, location: null, notes: null, typeId: null,
} as Appointment;
const profile = (currency: string) => ({
  user: { id: "owner" }, studio: { id: "studio", timezone: "UTC", currency }, modules: { finance: true },
} as Me);
let me = profile("CLP");
let cached: Appointment | null = appointment;
export const changes: unknown[] = [];
export const setCurrency = (currency: string) => { me = profile(currency); };
export const emptyCache = () => { cached = null; };
let locale = { languageTag: "en-US", decimalSeparator: "." };
export const setPriceFixture = (currency: string, languageTag: string, decimalSeparator: string) => {
  me = profile(currency);
  startsAt = undefined;
  cached = { ...appointment, priceCents: 150050 };
  locale = { languageTag, decimalSeparator };
};
export const getLocales = () => [locale];

export const useStudio = () => ({ me });
let startsAt: string | undefined;
export const setTodayRoute = (date: string, timezone: string) => {
  startsAt = date;
  me = { ...me, studio: { ...me.studio, timezone } };
};
export const useLocalSearchParams = () => ({ id, startsAt });
export const recallAppointment = () => cached;
export const recallTypes = () => [];
export const useTranslation = () => ({ t: (key: string) => key, i18n: { language: "es" } });
export const useLayout = () => ({ contentWidth: 360 });
export const useErrorText = () => () => "error";
export const useResource = () => ({ data: null, loading: false, error: null, reload: () => {} });
export const listAppointments = async () => ({ appointments: [], types: [] });
export const agendaDestinations: unknown[] = [];
export const router = { canGoBack: () => false, replace: () => {}, dismissTo: (destination: unknown) => { agendaDestinations.push(destination); } };
export const X = "X";
export const View = "View";
export const KeyboardAvoidingView = "KeyboardAvoidingView";
export const ScrollView = "ScrollView";
export const Text = "Text";
export const Platform = { OS: "ios" };
export const StyleSheet = { create: <T>(styles: T) => styles };
export const Button = "Button";
export const Field = "Field";
export const Chip = "Chip";
export const Notice = "Notice";
export const MessageState = "MessageState";
export const LoadingState = "LoadingState";
export const ScreenHeader = "ScreenHeader";
export const IconButton = "IconButton";
export const Section = "Section";
export const ToggleRow = "ToggleRow";
export const NO_AUTOFILL = {};
export const PickerButton = "PickerButton";
export const DatePickerSheet = "DatePickerSheet";
export const TimePickerSheet = "TimePickerSheet";
export const fonts = {};
export const colors = {};
export const fontSize = {};
export const spacing = {};
export const NEUTRAL_TYPE_COLOR = "";
export const confirmAction = () => {};
export const informThen = () => {};
export const patchAppointment = async (...args: unknown[]) => { changes.push(args); return { id }; };
export const updateAppointment = patchAppointment;
export const createAppointment = patchAppointment;
export const cancelAppointment = patchAppointment;
export class StudioApiError extends Error {}

const adapters = new Set([
  "react-native", "expo-router", "expo-localization", "react-i18next", "lucide-react-native", "@/api/studio",
  "@/components/button", "@/components/studio/pickers", "@/components/studio/ui",
  "@/lib/studio/appointment-cache", "@/lib/studio/studio-context", "@/lib/studio/confirm",
  "@/lib/studio/use-resource", "@/lib/layout", "@/lib/theme",
]);
registerHooks({
  resolve(specifier, context, next) {
    return adapters.has(specifier) ? { shortCircuit: true, url: import.meta.url } : next(specifier, context);
  },
});

