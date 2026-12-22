import { useEffect, useState } from "react";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { AppState } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import "@/lib/i18n";
import { sweepPhotoCache } from "@/lib/photo-temp-native";
import { ensureFreshInstall } from "@/lib/install-guard";
import { useNotificationRouting } from "@/lib/studio/notification-routing";
import { StudioRouteProvider } from "@/lib/studio/studio-route";
import { StudioProvider } from "@/lib/studio/studio-context";
import { colors, FONT_SOURCES } from "@/lib/theme";

// El splash nativo sigue arriba hasta que cargan las tipografías: sin esto
// el primer frame sale con la fuente del sistema y salta al cambiar.
void SplashScreen.preventAutoHideAsync();

// Antes de leer cualquier sesión: en iOS borra lo que quedó en el Keychain
// de una instalación anterior.
const installChecked = ensureFreshInstall();

export default function RootLayout() {
  const [loaded, error] = useFonts(FONT_SOURCES);
  const [installReady, setInstallReady] = useState(false);
  useNotificationRouting();

  useEffect(() => {
    sweepPhotoCache();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") sweepPhotoCache();
    });
    void installChecked.then(() => setInstallReady(true));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (error) console.error("No se pudieron cargar las tipografías", error);
    // Con error se sigue con la fuente del sistema: mejor que una pantalla
    // de arranque que no se va.
    if ((loaded || error) && installReady) SplashScreen.hide();
  }, [loaded, error, installReady]);

  if ((!loaded && !error) || !installReady) return null;

  return (
    <SafeAreaProvider>
      {/* Sesión del fotógrafo. El modo cliente no la usa: sigue sin cuenta. */}
      <StudioProvider>
        <StudioRouteProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.canvas },
              // Native stack: la navegación la maneja el sistema, no JS.
              animation: "slide_from_right",
            }}
          />
        </StudioRouteProvider>
      </StudioProvider>
    </SafeAreaProvider>
  );
}
