import "react-native-url-polyfill/auto";
import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { createChunkedStorage, type KeyValueBackend } from "@/lib/studio/chunked-storage";
import { hasSessionToLoad } from "@/lib/studio/errors";

/**
 * Sesión del fotógrafo: la misma cuenta de Supabase que la web. Aquí solo se
 * inicia sesión y se refresca el token; los datos van por `/api/studio/v1`,
 * que valida el JWT y aplica RLS. La llave anónima es pública por diseño.
 *
 * El modo cliente no pasa por aquí: sigue sin cuenta y sin Supabase.
 */

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const isStudioConfigured = URL !== "" && ANON_KEY !== "";

/** En la web (solo para desarrollo) no hay SecureStore. */
const backend: KeyValueBackend =
  Platform.OS === "web"
    ? {
        getItem: async (key) => globalThis.localStorage?.getItem(key) ?? null,
        setItem: async (key, value) => globalThis.localStorage?.setItem(key, value),
        deleteItem: async (key) => globalThis.localStorage?.removeItem(key),
      }
    : {
        getItem: (key) => SecureStore.getItemAsync(key),
        setItem: (key, value) => SecureStore.setItemAsync(key, value),
        deleteItem: (key) => SecureStore.deleteItemAsync(key),
      };

let client: SupabaseClient | null = null;

/**
 * Se crea al primer uso y no al importar: sin las variables, `createClient`
 * lanza, y eso no puede tumbar el modo cliente.
 */
export function getSupabase(): SupabaseClient {
  if (!isStudioConfigured) throw new Error("Supabase sin configurar");
  if (!client) {
    client = createClient(URL, ANON_KEY, {
      auth: {
        storage: createChunkedStorage(backend),
        storageKey: "nayra.studio.auth",
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
    // En segundo plano no hay timers fiables: el refresco se pausa y se
    // reanuda al volver, como indica Supabase para React Native.
    if (Platform.OS !== "web") {
      AppState.addEventListener("change", (state) => {
        if (!client) return;
        if (state === "active") void client.auth.startAutoRefresh();
        else void client.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}

/**
 * Access token de la sesión del fotógrafo, o `null` sin sesión o sin
 * configurar. Nunca lanza: quien lo manda como cabecera opcional (el modo
 * cliente, para que el dueño no cuente como cliente) funciona igual sin él.
 * Ojo: `getSession()` puede refrescar el token (y esperar a un refresco en
 * curso), así que ese llamante debe acotar la espera — el cliente usa un tope
 * de 1 s y sigue sin la cabecera si no llega.
 */
export async function getStudioAccessToken(): Promise<string | null> {
  if (!isStudioConfigured) return null;
  try {
    const { data } = await getSupabase().auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Hay sesión guardada, aunque el token necesite refresco o no se haya podido
 * refrescar por la red: sin conexión sigue guardada y el estudio reintenta.
 */
export async function hasStudioSession(): Promise<boolean> {
  if (!isStudioConfigured) return false;
  try {
    const { data, error } = await getSupabase().auth.getSession();
    return hasSessionToLoad({ session: data.session, error });
  } catch (cause) {
    console.warn("No se pudo leer la sesión del fotógrafo", cause);
    return false;
  }
}
