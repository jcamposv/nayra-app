import { Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import { createChunkedStorage } from "@/lib/studio/chunked-storage";

/**
 * En iOS el Keychain (donde guarda SecureStore) sobrevive a desinstalar la
 * app: al reinstalar, seguían ahí la sesión del fotógrafo, su bloqueo y las
 * galerías del cliente. En un teléfono prestado o de segunda mano eso abre
 * el estudio de otro.
 *
 * El sandbox de la app sí se borra al desinstalar. Se guarda el mismo id de
 * instalación en los dos sitios:
 *
 * - Keychain con id y sandbox sin él → es una instalación nueva sobre datos
 *   de una anterior: se borra todo lo de SecureStore.
 * - Keychain sin id → primer arranque de esta versión (o de la app): no se
 *   borra nada, para no cerrar la sesión a quien solo actualiza.
 *
 * Android borra SecureStore al desinstalar, así que solo aplica a iOS.
 */

const INSTALL_KEY = "nayra.installId";
const MARKER = "nayra-install-id";

/**
 * Claves fijas de SecureStore (session.ts, mode.ts, studio/biometrics.ts,
 * studio/push.ts). Las sesiones de galería cuelgan del índice. Una clave
 * nueva en SecureStore tiene que sumarse aquí.
 */
const FIXED_KEYS = [
  "nayra.deviceId",
  "nayra.activeGallery",
  "nayra.mode",
  "nayra.studio.biometric",
  "nayra.studio.pushToken",
  "nayra.studio.pushAsked",
  "nayra.studio.installationId",
];
const SESSIONS_INDEX = "nayra.sessions";
const STUDIO_AUTH = "nayra.studio.auth";

async function wipeSecureStore(): Promise<void> {
  const rawIndex = await SecureStore.getItemAsync(SESSIONS_INDEX);
  let galleryIds: string[] = [];
  try {
    const parsed: unknown = rawIndex ? JSON.parse(rawIndex) : [];
    if (Array.isArray(parsed)) galleryIds = parsed.filter((x) => typeof x === "string");
  } catch {
    // Índice ilegible: igual se borra abajo.
  }
  const keys = [...FIXED_KEYS, SESSIONS_INDEX, ...galleryIds.map((id) => `nayra.session.${id}`)];
  await Promise.all(keys.map((key) => SecureStore.deleteItemAsync(key)));
  await createChunkedStorage({
    getItem: (key) => SecureStore.getItemAsync(key),
    setItem: (key, value) => SecureStore.setItemAsync(key, value),
    deleteItem: (key) => SecureStore.deleteItemAsync(key),
  }).removeItem(STUDIO_AUTH);
}

async function run(): Promise<void> {
  if (Platform.OS !== "ios") return;
  const marker = new File(Paths.document, MARKER);
  const sandboxId = marker.exists ? marker.textSync() : null;
  const keychainId = await SecureStore.getItemAsync(INSTALL_KEY);

  if (sandboxId && sandboxId === keychainId) return;

  if (keychainId && !sandboxId) {
    console.info("Instalación nueva con datos de una anterior en el Keychain: se borran");
    await wipeSecureStore();
  }
  const id = sandboxId ?? randomUUID();
  if (!sandboxId) marker.write(id);
  await SecureStore.setItemAsync(INSTALL_KEY, id);
}

let pending: Promise<void> | null = null;

/**
 * Se corre una vez al arrancar, antes de leer cualquier sesión. Un fallo no
 * bloquea la app: se registra y se sigue con lo que haya.
 */
export function ensureFreshInstall(): Promise<void> {
  pending ??= run().catch((cause) => {
    console.error("No se pudo comprobar la instalación", cause);
  });
  return pending;
}
