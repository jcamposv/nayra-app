import { useEffect } from "react";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import "@/lib/i18n";
import { useNotificationRouting } from "@/lib/studio/notification-routing";
import { StudioProvider } from "@/lib/studio/studio-context";
import { colors, FONT_SOURCES } from "@/lib/theme";

// El splash nativo sigue arriba hasta que cargan las tipografías: sin esto
// el primer frame sale con la fuente del sistema y salta al cambiar.
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts(FONT_SOURCES);
  useNotificationRouting();

  useEffect(() => {
    if (error) console.error("No se pudieron cargar las tipografías", error);
    // Con error se sigue con la fuente del sistema: mejor que una pantalla
    // de arranque que no se va.
    if (loaded || error) SplashScreen.hide();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      {/* Sesión del fotógrafo. El modo cliente no la usa: sigue sin cuenta. */}
      <StudioProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.canvas },
            // Native stack: la navegación la maneja el sistema, no JS.
            animation: "slide_from_right",
          }}
        />
      </StudioProvider>
    </SafeAreaProvider>
  );
}
