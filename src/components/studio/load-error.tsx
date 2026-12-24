import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { MessageState } from "@/components/studio/ui";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, spacing } from "@/lib/theme";

/** No se pudo cargar el perfil: reintentar o salir de la cuenta. */
export function LoadError() {
  const { t } = useTranslation();
  const { loadError, reload, signOut } = useStudio();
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
          onPress={() => void signOut()}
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
