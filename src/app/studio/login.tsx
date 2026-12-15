import { useCallback, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";
import { ChevronLeft } from "lucide-react-native";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { Field, Notice } from "@/components/studio/ui";
import { useLayout } from "@/lib/layout";
import { setMode } from "@/lib/mode";
import { useStudio } from "@/lib/studio/studio-context";
import { isStudioConfigured } from "@/lib/studio/supabase";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/** Error de Supabase Auth → clave de texto. */
function authErrorKey(error: unknown): string {
  const { code, name, status } = (error ?? {}) as { code?: string; name?: string; status?: number };
  if (code === "invalid_credentials") return "studio.login.invalid";
  if (code === "email_not_confirmed") return "studio.login.unconfirmed";
  if (code === "over_request_rate_limit" || status === 429) return "studio.errors.tooManyRequests";
  if (name === "AuthRetryableFetchError" || status === 0) return "errors.offline";
  return "errors.generic";
}

/** Inicio de sesión con la misma cuenta de la web. */
export default function StudioLoginScreen() {
  const { t } = useTranslation();
  const { status, expired, signIn } = useStudio();
  const { contentWidth, isTablet } = useLayout();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const ready = email.trim().length > 3 && password.length > 0;

  const onSubmit = useCallback(async () => {
    if (!ready) return;
    setPending(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      router.replace("/studio");
    } catch (cause) {
      setError(t(authErrorKey(cause)));
    } finally {
      setPending(false);
    }
  }, [ready, signIn, email, password, t]);

  if (status === "ready" || status === "blocked" || status === "plan" || status === "mfa") {
    return <Redirect href="/studio" />;
  }

  const openWeb = (path: string) => void WebBrowser.openBrowserAsync(`${API_BASE}${path}`);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("studio.common.back")}
        onPress={() => {
          void setMode("client");
          if (router.canGoBack()) router.back();
          else router.replace("/welcome");
        }}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <ChevronLeft size={24} color={colors.foreground} strokeWidth={1.25} />
      </Pressable>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + spacing.md, maxWidth: contentWidth },
            isTablet && styles.centered,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <Logo size={56} layout="stack" />
          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              {t("studio.login.title")}
            </Text>
            <Text style={styles.hint}>{t("studio.login.hint")}</Text>
          </View>

          <View style={styles.form}>
            {expired ? <Notice text={t("studio.login.expired")} /> : null}
            {!isStudioConfigured ? (
              <Notice tone="error" text={t("studio.errors.notConfigured")} />
            ) : null}
            <Field
              label={t("studio.login.email")}
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Field
              ref={passwordRef}
              label={t("studio.login.password")}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setError(null);
              }}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void onSubmit()}
              error={error}
            />
            <Button
              label={pending ? t("studio.login.signingIn") : t("studio.login.submit")}
              onPress={() => void onSubmit()}
              disabled={!ready || !isStudioConfigured}
              loading={pending}
            />
            <Pressable
              accessibilityRole="link"
              onPress={() => openWeb("/forgot-password")}
              style={styles.link}
            >
              <Text style={styles.linkText}>{t("studio.login.forgot")}</Text>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => openWeb("/register")} style={styles.link}>
              <Text style={styles.linkMuted}>{t("studio.login.noAccount")}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  back: {
    width: 44,
    height: 44,
    marginLeft: spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, width: "100%" },
  centered: { alignSelf: "center", justifyContent: "center" },
  heading: { gap: 12, paddingTop: spacing.xl },
  title: {
    fontFamily: fonts.serif,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: serifTracking(34),
    color: colors.foreground,
  },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.md, lineHeight: 26, color: colors.muted },
  form: { gap: spacing.md, paddingTop: spacing.xl },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
  linkMuted: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted },
});
