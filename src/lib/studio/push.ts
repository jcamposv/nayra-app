import { Platform } from "react-native";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";

import { registerDevice, StudioApiError, unregisterDevice } from "@/api/studio";
import i18n from "@/lib/i18n";
import { registerWithLocaleFallback } from "@/lib/studio/device-locale";
import { isDeviceEmailUnverifiedError } from "@/lib/studio/errors";

/**
 * Avisos push del fotógrafo (Expo). El permiso NO se pide al arrancar: se
 * pide cuando el fotógrafo toca «Activar avisos» en la invitación de la lista
 * de galerías o en Ajustes, después de ver para qué sirven.
 *
 * El token se registra en `POST /devices` al iniciar sesión y en cada
 * arranque (refresca idioma, versión y `last_seen`, y la primera vez cuenta
 * como instalación en las métricas), y se borra en `DELETE /devices` al
 * cerrar sesión.
 */

const TOKEN_KEY = "nayra.studio.pushToken";
const ASKED_KEY = "nayra.studio.pushAsked";
const INSTALLATION_KEY = "nayra.studio.installationId";

const supported = Platform.OS === "ios" || Platform.OS === "android";

if (supported) {
  // Con la app abierta el aviso también se ve: es justo cuando el fotógrafo
  // espera la selección.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * `unavailable`: build de Android sin FCM (`google-services.json`), así que
 * no hay token posible. `token_in_use` y `failed`: hay permiso pero el
 * registro no salió; se recuerda para que Ajustes lo siga mostrando.
 */
export type PushStatus =
  | "granted"
  | "denied"
  | "undetermined"
  | "unsupported"
  | "unavailable"
  | "token_in_use"
  | "email_unverified"
  | "failed";

let lastProblem: "token_in_use" | "email_unverified" | "failed" | null = null;

function androidPushConfigured(): boolean {
  const extra = Constants.expoConfig?.extra as { androidPushConfigured?: boolean } | undefined;
  return extra?.androidPushConfigured === true;
}

export async function getPushStatus(): Promise<PushStatus> {
  if (!supported || !Device.isDevice) return "unsupported";
  if (Platform.OS === "android" && !androidPushConfigured()) return "unavailable";
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return lastProblem ?? "granted";
  return status === "denied" ? "denied" : "undetermined";
}

/** Los avisos del servidor van al canal `default`: en Android hay que crearlo. */
async function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name: i18n.t("studio.push.channel"),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Identificador de esta instalación, solo para `POST /devices`. Es aparte del
 * `deviceId` del modo cliente: el contrato pide que no se mande a otro lado.
 * Con él, el servidor sabe que el token sigue en el mismo teléfono cuando
 * otra cuenta inicia sesión aquí.
 */
async function installationId(): Promise<string> {
  const stored = await SecureStore.getItemAsync(INSTALLATION_KEY);
  if (stored) return stored;
  const created = randomUUID();
  await SecureStore.setItemAsync(INSTALLATION_KEY, created);
  return created;
}

export type SyncResult = "registered" | "skipped" | "token_in_use" | "email_unverified" | "failed";

/** Registra el token si ya hay permiso. No pide nada. */
export async function syncPushDevice(): Promise<SyncResult> {
  const status = await getPushStatus();
  if (
    status !== "granted" &&
    status !== "token_in_use" &&
    status !== "email_unverified" &&
    status !== "failed"
  ) return "skipped";
  await ensureChannel();
  let token: string;
  try {
    token = (await Notifications.getExpoPushTokenAsync({ projectId: projectId() })).data;
  } catch (cause) {
    // Sin token no hay avisos: se registra el fallo para que Ajustes lo diga
    // en vez de dar por activados unos avisos que nunca llegarán.
    console.error("No se pudo obtener el token de push", cause);
    lastProblem = "failed";
    return "failed";
  }
  try {
    await registerWithLocaleFallback(registerDevice, {
      expoPushToken: token,
      platform: Platform.OS === "ios" ? "ios" : "android",
      appVersion: Constants.expoConfig?.version ?? "0.0.0",
      locale: i18n.language,
      installationId: await installationId(),
    });
  } catch (cause) {
    // El token sigue con otra cuenta en otra instalación: no es motivo para
    // cortar el login. Los avisos no llegan a esta cuenta hasta que la otra
    // cierre sesión; Ajustes lo explica.
    if (cause instanceof StudioApiError && cause.reason === "token_in_use") {
      console.warn("El token de push pertenece a otra cuenta");
      lastProblem = "token_in_use";
      return "token_in_use";
    }
    if (isDeviceEmailUnverifiedError(cause)) {
      lastProblem = "email_unverified";
      return "email_unverified";
    }
    throw cause;
  }
  lastProblem = null;
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  return "registered";
}

/** Pide el permiso del sistema y, si lo dan, registra el teléfono. */
export async function enablePush(): Promise<PushStatus> {
  if (!supported || !Device.isDevice) return "unsupported";
  if (Platform.OS === "android" && !androidPushConfigured()) return "unavailable";
  await SecureStore.setItemAsync(ASKED_KEY, "1");
  await ensureChannel();
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== "granted") return status === "denied" ? "denied" : "undetermined";
  const result = await syncPushDevice();
  return result === "registered" || result === "skipped" ? "granted" : result;
}

/** Si ya se mostró la invitación (aceptada o no): no se insiste. */
export async function pushInviteSeen(): Promise<boolean> {
  return (await SecureStore.getItemAsync(ASKED_KEY)) === "1";
}

export async function dismissPushInvite(): Promise<void> {
  await SecureStore.setItemAsync(ASKED_KEY, "1");
}

/**
 * Al cerrar sesión. Si falla (sin red), el servidor lo limpia solo: el token
 * pasa a la siguiente cuenta que inicie sesión en este teléfono, o Expo lo
 * marca `DeviceNotRegistered`.
 */
export async function unregisterPushDevice(): Promise<void> {
  if (!supported) return;
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  if (!token) return;
  try {
    await unregisterDevice(token);
  } catch (cause) {
    console.warn("No se pudo borrar el dispositivo de los avisos", cause);
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}
