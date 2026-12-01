import * as SecureStore from "expo-secure-store";

/**
 * Con qué entrada se usó la app por última vez: «Tengo un código» (cliente)
 * o «Soy fotógrafo». El arranque vuelve a la misma.
 */
export type AppMode = "client" | "studio";

const KEY = "nayra.mode";

export async function getMode(): Promise<AppMode | null> {
  try {
    const value = await SecureStore.getItemAsync(KEY);
    return value === "client" || value === "studio" ? value : null;
  } catch {
    return null;
  }
}

export async function setMode(mode: AppMode): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, mode);
  } catch (cause) {
    // Solo decide la pantalla del próximo arranque: no vale la pena cortar
    // el flujo por esto.
    console.warn("No se pudo guardar el modo", cause);
  }
}
