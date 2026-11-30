import { useCallback, useEffect, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Download, X } from "lucide-react-native";

import {
  ApiError,
  fetchCover,
  redeemDownloadCode,
  refreshDownloads,
  type DownloadItem,
} from "@/api/client";
import { Button } from "@/components/button";
import { ProtectedLine } from "@/components/protected-line";
import { useGallery } from "@/lib/gallery-context";
import { useLayout } from "@/lib/layout";
import {
  colors,
  fonts,
  fontSize,
  radius,
  serifTracking,
  spacing,
} from "@/lib/theme";

const ERRORS: Record<string, string> = {
  invalid_code: "download.errors.invalid",
  code_expired: "download.errors.expired",
  code_exhausted: "download.errors.exhausted",
  code_revoked: "download.errors.revokedError",
  needs_selection: "download.errors.needsSelection",
  no_photos: "download.errors.noPhotos",
  too_many_attempts: "download.errors.tooManyAttempts",
  offline: "errors.offline",
};

export default function DownloadScreen() {
  const { t } = useTranslation();
  const { session, manifest } = useGallery();
  const { contentWidth, isTablet } = useLayout();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<DownloadItem[] | null>(null);
  const [zipUrl, setZipUrl] = useState<string | null>(null);
  const [grant, setGrant] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);

  // La portada de la propia galería: es contenido, no adorno — le dice al
  // cliente de qué sesión son las fotos que está a punto de descargar.
  useEffect(() => {
    const token = session?.token;
    if (!token || !manifest?.gallery.hasCover) return;
    let active = true;
    fetchCover(token)
      .then((result) => {
        if (active) setCover(result.url);
      })
      .catch(() => {
        // Sin portada la pantalla funciona igual.
      });
    return () => {
      active = false;
    };
  }, [session?.token, manifest?.gallery.hasCover]);

  const onRedeem = useCallback(async () => {
    if (!session) return;
    setPending(true);
    setError(null);
    try {
      const result = await redeemDownloadCode(session.token, code);
      setItems(result.items);
      setZipUrl(result.zipUrl);
      setGrant(result.grant ?? null);
    } catch (cause) {
      const key = cause instanceof ApiError ? ERRORS[cause.code] : undefined;
      setError(t(key ?? "errors.generic"));
    } finally {
      setPending(false);
    }
  }, [session, code, t]);

  /**
   * Las URLs firmadas viven 15 minutos. Si ya caducaron se piden otras con el
   * grant, que NO gasta un uso del código — a diferencia de la web, donde el
   * cliente tiene que volver a canjear solo por haber tardado.
   */
  const open = useCallback(
    async (url: string) => {
      try {
        await Linking.openURL(url);
      } catch {
        if (!session || !grant) return;
        try {
          const fresh = await refreshDownloads(session.token, grant);
          setItems(fresh.items);
          setZipUrl(fresh.zipUrl);
        } catch {
          setError(t("errors.generic"));
        }
      }
    },
    [session, grant, t],
  );

  const ready = items !== null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View
        style={[
          styles.bar,
          { maxWidth: contentWidth },
          isTablet && styles.centered,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("download.close")}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <X size={24} color={colors.foreground} strokeWidth={1.25} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: contentWidth },
          // En tablet el contenido se centra en el hueco: sin esto queda
          // colgando arriba con media pantalla en blanco debajo.
          isTablet && styles.centeredFill,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* La portada de la sesión dice de qué son las fotos; sin portada
            no se pone nada en su lugar. */}
        {cover && !ready ? (
          <Image
            source={{ uri: cover, cacheKey: "gallery-cover" }}
            contentFit="cover"
            transition={220}
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={styles.cover}
          />
        ) : null}

        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header">
            {ready ? t("download.ready") : t("download.title")}
          </Text>
          <Text style={styles.hint}>
            {ready ? t("download.readyHint") : t("download.hint")}
          </Text>
        </View>

        {ready ? (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>{t("download.label")}</Text>
              <Text style={[styles.input, styles.inputReadOnly]} selectable>
                {code}
              </Text>
            </View>

            <View style={styles.list}>
              {items.map((item, i) => (
                <Pressable
                  key={item.name}
                  accessibilityRole="button"
                  accessibilityLabel={t("download.photo", { number: i + 1 })}
                  onPress={() => void open(item.url)}
                  style={({ pressed }) => [
                    styles.item,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.itemLabel}>
                    {t("download.photo", { number: i + 1 })}
                  </Text>
                  <Download size={24} color={colors.foreground} strokeWidth={1.25} />
                </Pressable>
              ))}
            </View>

            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}

            <View style={styles.footer}>
              {zipUrl ? (
                <Button
                  label={t("download.zipAll", { count: items.length })}
                  onPress={() => void open(zipUrl)}
                />
              ) : null}
              <ProtectedLine
                text={t("protection.downloadHint")}
                align="start"
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.field}>
              <Text style={styles.label} nativeID="download-code-label">
                {t("download.label")}
              </Text>
              <TextInput
                value={code}
                onChangeText={(value) => {
                  setCode(value.toUpperCase());
                  setError(null);
                }}
                placeholder={t("download.placeholder")}
                placeholderTextColor={colors.muted}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={20}
                style={[styles.input, error ? styles.inputError : null]}
                accessibilityLabelledBy="download-code-label"
                accessibilityLabel={t("download.label")}
              />
              {error ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
            </View>

            <Button
              label={pending ? t("download.redeeming") : t("download.redeem")}
              onPress={() => void onRedeem()}
              loading={pending}
              disabled={code.trim().length === 0}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  pressed: { opacity: 0.6 },
  bar: { paddingHorizontal: spacing.xs, width: "100%" },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.lg,
    width: "100%",
  },
  centered: { alignSelf: "center" },
  centeredFill: { alignSelf: "center", justifyContent: "center" },
  cover: { height: 168, backgroundColor: colors.surface },
  heading: { gap: spacing.sm },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
  },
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
    fontSize: fontSize.md,
    letterSpacing: 1,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  // Ya canjeado: el código se muestra, no se edita.
  inputReadOnly: {
    lineHeight: 54,
    borderColor: colors.border,
    overflow: "hidden",
  },
  inputError: { borderColor: colors.destructive },
  error: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.destructive,
  },
  // Cartelas: una línea de 1px debajo de cada foto, sin cajas.
  list: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  item: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  itemLabel: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  footer: { marginTop: "auto", gap: 12 },
});
