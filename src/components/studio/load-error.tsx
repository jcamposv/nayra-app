import { useEffect, useRef, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { MessageState } from "@/components/studio/ui";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, spacing } from "@/lib/theme";

/**
 * No se pudo cargar el perfil: reintentar o salir de la cuenta. Salir pide
 * confirmación como en Ajustes, porque debajo puede haber algo sin guardar.
 * No usa `confirmAction`: su diálogo solo se ve con el estudio a la vista, y
 * aquí está tapado.
 */
export function LoadError() {
  const { t } = useTranslation();
  const { loadError, reload, signOut } = useStudio();
  const [leaving, setLeaving] = useState(false);
  // El diálogo puede sobrevivir a la pantalla (el reintento entró solo).
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  function leave() {
    if (!shown.current) return;
    setLeaving(true);
    void signOut().finally(() => setLeaving(false));
  }

  function confirmSignOut() {
    const title = t("studio.settings.signOutTitle");
    const message = t("studio.settings.signOutBody");
    // En la web `Alert.alert` no hace nada.
    if (Platform.OS === "web") {
      if (globalThis.confirm?.(`${title}\n\n${message}`)) leave();
      return;
    }
    Alert.alert(title, message, [
      { text: t("studio.common.cancel"), style: "cancel" },
      { text: t("studio.settings.signOut"), style: "destructive", onPress: leave },
    ]);
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={t(loadError ?? "errors.generic")}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
        <Button
          label={t("studio.settings.signOut")}
          variant="ghost"
          loading={leaving}
          onPress={confirmSignOut}
          style={styles.signOut}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { flexGrow: 1 },
  signOut: { marginHorizontal: spacing.lg, marginBottom: spacing.lg },
});
