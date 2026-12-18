import { useCallback, useRef, useState } from "react";
import { Platform, type TextInput } from "react-native";
import { Redirect, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { API_BASE } from "@/api/studio";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { AuthLink, AuthScreen } from "@/components/studio/auth-screen";
import { Field, Notice } from "@/components/studio/ui";
import { setMode } from "@/lib/mode";
import { useStudio } from "@/lib/studio/studio-context";
import { isStudioConfigured } from "@/lib/studio/supabase";

/** Error de Supabase Auth → clave de texto. */
function authErrorKey(error: unknown): string {
  const { code, status } = (error ?? {}) as { code?: string; status?: number };
  if (code === "invalid_credentials") return "studio.login.invalid";
  if (code === "email_not_confirmed") return "studio.login.unconfirmed";
  if (code === "over_request_rate_limit" || status === 429) return "studio.errors.tooManyRequests";
  // Solo sin respuesta: un 5xx de Auth no es la conexión de quien escribe.
  if (status === 0) return "errors.offline";
  return "errors.generic";
}

/** Inicio de sesión con la misma cuenta de la web. */
export default function StudioLoginScreen() {
  const { t } = useTranslation();
  const { status, expired, signIn } = useStudio();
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

  const android = Platform.OS === "android";
  const submit = (
    <Button
      label={pending ? t("studio.login.signingIn") : t("studio.login.submit")}
      onPress={() => void onSubmit()}
      disabled={!ready || !isStudioConfigured}
      loading={pending}
    />
  );

  return (
    <AuthScreen
      title={t("studio.login.title")}
      hint={t("studio.login.hint")}
      top={<Logo size={56} layout="stack" />}
      androidFooter={android ? submit : null}
      onBack={() => {
        void setMode("client");
        if (router.canGoBack()) router.back();
        else router.replace("/welcome");
      }}
    >
      {expired ? <Notice text={t("studio.login.expired")} /> : null}
      {!isStudioConfigured ? <Notice tone="error" text={t("studio.errors.notConfigured")} /> : null}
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
      {android ? null : submit}
      <AuthLink
        role="link"
        label={t("studio.login.forgot")}
        onPress={() => openWeb("/forgot-password")}
      />
      <AuthLink
        role="link"
        muted
        label={t("studio.login.noAccount")}
        onPress={() => openWeb("/register")}
      />
    </AuthScreen>
  );
}
