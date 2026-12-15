import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { Redirect, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { MfaChallenge } from "@/components/studio/mfa/challenge";
import { LoadingState, MessageState } from "@/components/studio/ui";
import { authenticate, biometricsEnabled, useBiometricKind } from "@/lib/studio/biometrics";
import { canLinkToBilling } from "@/lib/studio/plan";
import { useStudio } from "@/lib/studio/studio-context";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/** Tras este tiempo en segundo plano, se vuelve a pedir la biometría. */
const RELOCK_AFTER_MS = 60_000;

/**
 * Bloqueo con Face ID / huella, si el fotógrafo lo activó en Ajustes. Se
 * pide al abrir y al volver tras un minuto fuera, pero solo con el estudio a
 * la vista (`ready`): en el paso del código, quien vuelve de su app de
 * autenticación no se encuentra el aviso del sistema encima del campo. El
 * bloqueo queda puesto y se pide al entrar.
 */
function useBiometricLock(ready: boolean) {
  const [locked, setLocked] = useState<boolean | null>(null);
  const backgroundAt = useRef<number | null>(null);
  // Sube en cada vuelta tras un minuto fuera: se pide de nuevo aunque el
  // bloqueo siguiera puesto.
  const [returns, setReturns] = useState(0);

  const unlock = useCallback(async () => {
    try {
      if (await authenticate()) setLocked(false);
    } catch (cause) {
      console.warn("Falló la biometría", cause);
    }
  }, []);

  useEffect(() => {
    let active = true;
    biometricsEnabled()
      .then((enabled) => {
        if (!active) return;
        setLocked(enabled);
      })
      .catch(() => {
        if (active) setLocked(false);
      });
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") backgroundAt.current = Date.now();
      if (state !== "active" || backgroundAt.current === null) return;
      const away = Date.now() - backgroundAt.current;
      backgroundAt.current = null;
      if (away < RELOCK_AFTER_MS) return;
      void biometricsEnabled().then((enabled) => {
        if (!enabled) return;
        setLocked(true);
        setReturns((n) => n + 1);
      });
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  // Cada vez que queda bloqueado con el estudio a la vista, o que el estudio
  // aparece estando bloqueado: primero se pinta la pantalla del bloqueo y
  // después sale el aviso del sistema.
  useEffect(() => {
    if (!ready || !locked) return;
    const frame = requestAnimationFrame(() => void unlock());
    return () => cancelAnimationFrame(frame);
  }, [ready, locked, returns, unlock]);

  return { locked, unlock };
}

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
  const { status, blocked, loadError, reload, signOut } = useStudio();
  const { locked, unlock } = useBiometricLock(status === "ready");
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

  return (
    <View style={styles.root}>
      {/* Con un estado encima, lo de abajo no se ve, no se lee ni se toca.
          `display: none` y no solo `importantForAccessibility`: en Android
          las pantallas del Stack nativo seguían en el árbol de
          accesibilidad (TalkBack leía el estudio con la app bloqueada). Se
          oculta sin desmontar para no perder la ruta pedida. */}
      <View
        style={[styles.root, overlay ? styles.hidden : null]}
        importantForAccessibility={overlay ? "no-hide-descendants" : "auto"}
        aria-hidden={overlay ? true : undefined}
        pointerEvents={overlay ? "none" : "auto"}
      >
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.canvas },
            animation: "slide_from_right",
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="gallery/[id]/new-code" options={{ presentation: "modal" }} />
          <Stack.Screen name="appointment/[id]" options={{ presentation: "modal" }} />
        </Stack>
      </View>
      {/* Fondo bajo la barra de estado: al hacer scroll, el contenido pasaba
          por debajo del reloj y los iconos. */}
      <View pointerEvents="none" style={[styles.statusBar, { height: insets.top }]} />
      {overlay ? <View style={styles.overlay}>{overlay}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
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
