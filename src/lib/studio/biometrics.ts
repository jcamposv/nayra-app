import { useEffect, useState } from "react";
import { Platform } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

import i18n from "@/lib/i18n";

/** Bloqueo opcional del modo fotógrafo con Face ID / huella. */

const KEY = "nayra.studio.biometric";
const preferenceListeners = new Set<(enabled: boolean) => void>();

export function subscribeToBiometricPreference(listener: (enabled: boolean) => void) {
  preferenceListeners.add(listener);
  return () => { preferenceListeners.delete(listener); };
}

export async function biometricsAvailable(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const [hardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hardware && enrolled;
}

export async function biometricsEnabled(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  return (await SecureStore.getItemAsync(KEY)) === "1";
}

export async function setBiometricsEnabled(enabled: boolean): Promise<void> {
  if (enabled) await SecureStore.setItemAsync(KEY, "1");
  else await SecureStore.deleteItemAsync(KEY);
  for (const listener of preferenceListeners) listener(enabled);
}

export async function authenticate(): Promise<boolean> {
  // Al recrear la actividad se monta otro bloqueo, pero Expo puede seguir
  // esperando al aviso anterior y rechazar hasta los reintentos. Cancelar
  // esa solicitud nativa antes de vincular el aviso a la actividad actual.
  if (Platform.OS === "android") await LocalAuthentication.cancelAuthenticate();
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: i18n.t("studio.lock.prompt"),
    cancelLabel: i18n.t("studio.common.cancel"),
  });
  return result.success;
}

/**
 * Qué biometría ofrece el teléfono, para decirlo con su nombre: «Face ID» en
 * un iPhone con cara, «huella» en un Android solo con huella. Con varias (o
 * sin saberlo) se usa el texto genérico.
 */
export type BiometricKind = "faceId" | "touchId" | "fingerprint" | "face" | "generic";

export async function biometricKind(): Promise<BiometricKind> {
  if (Platform.OS === "web") return "generic";
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
  if (Platform.OS === "ios") return face ? "faceId" : finger ? "touchId" : "generic";
  if (types.length !== 1) return "generic";
  return face ? "face" : finger ? "fingerprint" : "generic";
}

export function useBiometricKind(): BiometricKind {
  const [kind, setKind] = useState<BiometricKind>("generic");
  useEffect(() => {
    let active = true;
    biometricKind()
      .then((value) => {
        if (active) setKind(value);
      })
      .catch((cause) => console.warn("No se pudo leer el tipo de biometría", cause));
    return () => {
      active = false;
    };
  }, []);
  return kind;
}
