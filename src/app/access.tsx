import { useCallback, useState } from "react";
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
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronLeft } from "lucide-react-native";

import { ApiError, openGallery } from "@/api/client";
import { Button } from "@/components/button";
import { Logo } from "@/components/logo";
import { ProtectedLine } from "@/components/protected-line";
import {
  ACCESS_CODE_LENGTH,
  formatAccessCode,
  normalizeCode,
} from "@/lib/access-code";
import { useLayout } from "@/lib/layout";
import { setMode } from "@/lib/mode";
import {
  colors,
  fonts,
  fontSize,
  radius,
  serifTracking,
  spacing,
} from "@/lib/theme";

/** Códigos del backend → texto. La API responde con códigos estables, sin
 *  prosa ni claves de i18n, así que los textos los pone la app. */
const ERRORS: Record<string, string> = {
  invalid_code: "access.invalid",
  gallery_unavailable: "access.unavailable",
  too_many_attempts: "access.tooManyAttempts",
  offline: "errors.offline",
};

export default function AccessCodeScreen() {
  const { t } = useTranslation();
  const { contentWidth, isTablet } = useLayout();
  const insets = useSafeAreaInsets();
  // Un enlace que falló manda aquí el código y el motivo, para que el
  // cliente no tenga que reescribirlo ni adivinar qué pasó.
  const params = useLocalSearchParams<{ code?: string; reason?: string }>();
  const [code, setCode] = useState(() => formatAccessCode(params.code ?? ""));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    params.reason ? t(ERRORS[params.reason] ?? "errors.generic") : null,
  );


  const onChange = useCallback((value: string) => {
    setCode(formatAccessCode(value));
    setError(null);
  }, []);

  const onSubmit = useCallback(async () => {
    setPending(true);
    setError(null);
    try {
      await openGallery(normalizeCode(code));
      router.replace("/gallery");
    } catch (cause) {
      const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
      setError(t(key ?? "errors.generic"));
    } finally {
      setPending(false);
    }
  }, [code, t]);


  const ready = normalizeCode(code).length === ACCESS_CODE_LENGTH;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      {/* Salida visible cuando se llega desde "Tus galerías": el gesto del
          sistema existe, pero no se ve. */}
      {router.canGoBack() ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("galleries.title")}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <ChevronLeft size={24} color={colors.foreground} strokeWidth={1.25} />
        </Pressable>
      ) : null}

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            // En tablet el contenido se centra y se acota: un campo de
            // 2000px de ancho no es un formulario, es una pancarta.
            { paddingBottom: insets.bottom + spacing.md, maxWidth: contentWidth },
            isTablet && styles.contentCentered,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Logo size={72} layout="stack" />

          <View style={styles.heading}>
            <Text style={styles.title} accessibilityRole="header">
              {t("access.title")}
            </Text>
            <Text style={styles.hint}>{t("access.hint")}</Text>
          </View>

          <View style={styles.form}>
            <View style={styles.field}>
              {/* Etiqueta visible, no solo placeholder: al escribir, un
                  placeholder desaparece y con él la única pista de qué va aquí. */}
              <Text style={styles.label} nativeID="access-code-label">
                {t("access.label")}
              </Text>
              <TextInput
                value={code}
                onChangeText={onChange}
                placeholder={t("access.placeholder")}
                placeholderTextColor={colors.muted}
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                // 10 caracteres + el guión que inserta el formateador.
                maxLength={ACCESS_CODE_LENGTH + 1}
                style={[styles.input, error ? styles.inputError : null]}
                accessibilityLabelledBy="access-code-label"
                accessibilityLabel={t("access.label")}
                onSubmitEditing={ready ? () => void onSubmit() : undefined}
                returnKeyType="go"
              />
              {error ? (
                // Junto al campo y con role alert para que lectores de
                // pantalla lo anuncien al aparecer.
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
            </View>

            <Button
              label={pending ? t("access.opening") : t("access.submit")}
              onPress={() => void onSubmit()}
              disabled={!ready}
              loading={pending}
            />

            <Text style={styles.noCode}>{t("access.noCode")}</Text>

            {/* La otra entrada de la app, para quien llegó aquí sin pasar por
                la bienvenida (p. ej. tras salir de su última galería). */}
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                void setMode("studio");
                router.push("/studio");
              }}
              style={styles.studioLink}
            >
              <Text style={styles.studioLinkText}>{t("access.studioLink")}</Text>
            </Pressable>
          </View>

          <ProtectedLine
            text={t("protection.notice")}
            align="start"
            style={styles.notice}
          />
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
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    width: "100%",
  },
  contentCentered: { alignSelf: "center", justifyContent: "center" },
  heading: { gap: 12, paddingTop: spacing.xl },
  title: {
    fontFamily: fonts.serif,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: serifTracking(34),
    color: colors.foreground,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.md,
    lineHeight: 26,
    color: colors.muted,
  },
  form: { gap: spacing.md, paddingTop: spacing.xl },
  field: { gap: spacing.sm },
  label: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    lineHeight: 20,
    color: colors.foreground,
  },
  input: {
    height: 56,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.surface,
    fontFamily: fonts.sansSemibold,
    fontSize: 20,
    letterSpacing: 1.2,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  inputError: { borderColor: colors.destructive },
  error: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.destructive,
  },
  studioLink: { minHeight: 44, justifyContent: "center" },
  studioLinkText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
  noCode: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
  },
  // Pegada abajo cuando sobra alto; con el teclado abierto sigue al final
  // del contenido en vez de taparlo.
  notice: {
    marginTop: "auto",
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
