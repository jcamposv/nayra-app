import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router, useNavigation } from "expo-router";

import { getMode } from "@/lib/mode";
import { listSessions } from "@/lib/session";
import { takePendingNotificationRoute } from "@/lib/studio/notification-routing";
import { hasStudioSession } from "@/lib/studio/supabase";
import { colors } from "@/lib/theme";

/**
 * Arranque. Vuelve a la entrada que se usó por última vez:
 *
 * - Fotógrafo con sesión → su estudio (o la pantalla del aviso que abrió la
 *   app).
 * - Cliente: sin galerías pide el código, con una entra directo, y con
 *   varias muestra la lista para que elija.
 * - Sin nada guardado → la bienvenida con las dos entradas.
 */
export default function BootScreen() {
  const navigation = useNavigation();
  useEffect(() => {
    let active = true;
    void (async () => {
      const [mode, studio, sessions] = await Promise.all([
        getMode(),
        hasStudioSession(),
        listSessions().catch(() => []),
      ]);
      // Un enlace que llegó mientras se leía (la app recién abierta) ya
      // navegó a su pantalla: el arranque no la pisa.
      if (!active || !navigation.isFocused()) return;
      // Después de las lecturas: la respuesta del aviso llega en paralelo.
      const notificationRoute = takePendingNotificationRoute();
      if (studio && (notificationRoute || mode !== "client" || sessions.length === 0)) {
        router.replace((notificationRoute ?? "/studio") as never);
      } else if (sessions.length === 1) router.replace("/gallery");
      else if (sessions.length > 1) router.replace("/galleries");
      else router.replace("/welcome");
    })();
    return () => {
      active = false;
    };
  }, [navigation]);

  return (
    <View style={styles.root}>
      <ActivityIndicator color={colors.foreground} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.canvas,
  },
});
