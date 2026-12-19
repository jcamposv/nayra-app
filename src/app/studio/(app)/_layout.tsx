import { Platform, StyleSheet, Text, View } from "react-native";
import { Redirect, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { MfaChallenge } from "@/components/studio/mfa/challenge";
import { StudioContentVisible } from "@/components/studio/studio-modal";
import { LoadingState, MessageState } from "@/components/studio/ui";
import { useBiometricKind } from "@/lib/studio/biometrics";
import { StudioBoundary } from "@/lib/studio/privacy-view";
import { useBiometricLock } from "@/lib/studio/use-biometric-lock";
import { canLinkToBilling } from "@/lib/studio/plan";
import { StudioRecoveryActive } from "@/lib/studio/studio-route";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

// En iOS una presentación modal de UIKit sale del árbol protegido y
// puede sobrevivir al bloqueo. Mantener la animación dentro del Stack.
const sheet = Platform.OS === "ios"
  ? { animation: "slide_from_bottom" as const }
  : { presentation: "modal" as const };

function Blocked({ reason }: { reason: "no_studio" | "email_unverified" }) {
  const { t } = useTranslation();
  const { reload, signOut } = useStudio();
  const noStudio = reason === "no_studio";
  return (
    <SafeAreaView style={styles.blocked}>
      <Logo size={32} />
      <Text style={styles.blockedTitle} accessibilityRole="header">
        {t(noStudio ? "studio.blocked.noStudioTitle" : "studio.blocked.emailUnverifiedTitle")}
      </Text>
      <Text style={styles.blockedBody}>
        {t(noStudio ? "studio.blocked.noStudioBody" : "studio.blocked.emailUnverifiedBody")}
      </Text>
      <View style={styles.blockedActions}>
        <Button
          label={t("studio.blocked.openWeb")}
          onPress={() => void WebBrowser.openBrowserAsync(API_BASE)}
        />
        <Button label={t("studio.blocked.retry")} variant="ghost" onPress={() => void reload()} />
        <Button label={t("studio.settings.signOut")} variant="ghost" onPress={() => void signOut()} />
      </View>
    </SafeAreaView>
  );
}

/**
 * El plan (Gratis) no incluye la app. Solo informa: el botón a la facturación
 * aparece en la web, no en iOS ni Android (ver `canLinkToBilling`). «Ya mejoré
 * mi plan» vuelve a pedir `/me` y no llama a nada más.
 */
function PlanRequired() {
  const { t } = useTranslation();
  const { me, reload, signOut } = useStudio();
  const upgradeUrl = me?.plan.upgradeUrl ?? API_BASE;
  return (
    <SafeAreaView style={styles.blocked}>
      <Logo size={32} />
      <Text style={styles.blockedTitle} accessibilityRole="header">
        {t("studio.plan.title")}
      </Text>
      <Text style={styles.blockedBody}>{t("studio.plan.body")}</Text>
      <View style={styles.blockedActions}>
        {canLinkToBilling(Platform.OS) ? (
          <Button
            label={t("studio.plan.upgrade")}
            onPress={() => void WebBrowser.openBrowserAsync(upgradeUrl)}
          />
        ) : null}
        <Button
          label={t("studio.plan.recheck")}
          variant={canLinkToBilling(Platform.OS) ? "ghost" : "primary"}
          onPress={() => void reload()}
        />
        <Button label={t("studio.settings.signOut")} variant="ghost" onPress={() => void signOut()} />
      </View>
    </SafeAreaView>
  );
}

/**
 * Todo lo que necesita sesión de fotógrafo pasa por aquí: sin sesión, al
 * login; con la contraseña puesta y sin el código de la verificación en dos
 * pasos, la pantalla del código; sin estudio o sin correo confirmado, la
 * explicación; sin la app en el plan, la pantalla del plan; y el bloqueo
 * biométrico opcional. La protección de capturas NO aplica: es del modo
 * cliente.
 */
export const unstable_settings = { initialRouteName: "(tabs)" };

export default function StudioAppLayout() {
  const { t } = useTranslation();
  const { status, sessionCurrent, blocked, loadError, reload, signOut } = useStudio();
  const { ready, enabled, locked, cycle, onResume, unlock, canRecover } = useBiometricLock(status === "ready", sessionCurrent);
  const biometric = useBiometricKind();
  const insets = useSafeAreaInsets();

  if (status === "signedOut") return <Redirect href="/studio/login" />;

  // El Stack queda siempre montado y los estados van encima: si se montara
  // después de la carga, el navegador perdería la ruta pedida (un aviso que
  // abre una galería, por ejemplo).
  let overlay: React.ReactNode = null;
  if (status === "loading" || locked === null) {
    overlay = <LoadingState />;
  } else if (status === "mfa") {
    overlay = <MfaChallenge />;
  } else if (status === "blocked" && blocked) {
    overlay = <Blocked reason={blocked} />;
  } else if (status === "plan") {
    overlay = <PlanRequired />;
  } else if (status === "error") {
    overlay = (
      <SafeAreaView style={styles.root}>
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={t(loadError ?? "errors.generic")}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
      </SafeAreaView>
    );
  } else if (locked) {
    overlay = (
      <SafeAreaView style={styles.blocked}>
        <Logo size={32} />
        <Text style={styles.blockedTitle} accessibilityRole="header">
          {t("studio.lock.title")}
        </Text>
        <Text style={styles.blockedBody}>
          {biometric === "generic" ? t("studio.lock.body") : t(`studio.lock.bodyBy.${biometric}`)}
        </Text>
        <View style={styles.blockedActions}>
          <Button label={t("studio.lock.unlock")} onPress={() => void unlock()} />
          <Button label={t("studio.settings.signOut")} variant="ghost" onPress={() => void signOut()} />
        </View>
      </SafeAreaView>
    );
  }

  const visible = ready && !overlay;
  return (
    <View style={styles.root}>
      {/* Con un estado encima, lo de abajo no se ve, no se lee ni se toca.
          `display: none` y no solo `importantForAccessibility`: en Android
          las pantallas del Stack nativo seguían en el árbol de
          accesibilidad (TalkBack leía el estudio con la app bloqueada). Se
          oculta sin desmontar para no perder la ruta pedida. */}
      <StudioBoundary
        style={styles.privacyView}
        visible={visible}
        armed={visible && enabled}
        acknowledgedCycle={cycle}
        onResume={onResume}
      >
        <View
          style={[styles.root, visible ? null : styles.hidden]}
          importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
          aria-hidden={visible ? undefined : true}
          pointerEvents={visible ? "auto" : "none"}
        >
          <StudioRecoveryActive.Provider value={canRecover}>
            <StudioContentVisible.Provider value={visible}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.canvas },
                  animation: "slide_from_right",
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="gallery/[id]/new-code" options={sheet} />
                <Stack.Screen name="appointment/[id]" options={sheet} />
              </Stack>
            </StudioContentVisible.Provider>
          </StudioRecoveryActive.Provider>
        </View>
      </StudioBoundary>
      {/* Fondo bajo la barra de estado: al hacer scroll, el contenido pasaba
          por debajo del reloj y los iconos. */}
      <View pointerEvents="none" style={[styles.statusBar, { height: insets.top }]} />
      {overlay ? <View style={styles.overlay}>{overlay}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  privacyView: { position: "absolute", width: 1, height: 1 },
  hidden: { display: "none" },
  statusBar: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.canvas },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: colors.canvas },
  blocked: {
    flex: 1,
    backgroundColor: colors.canvas,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  blockedTitle: {
    fontFamily: fonts.serif,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: serifTracking(28),
    color: colors.foreground,
    marginTop: spacing.sm,
  },
  blockedBody: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  blockedActions: { gap: spacing.sm, marginTop: spacing.md },
});
