import { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";
import { useGallery } from "@/lib/gallery-context";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, radius, serifTracking, spacing } from "@/lib/theme";

export default function SubmitSelectionScreen() {
  const { t, i18n } = useTranslation();
  const { manifest, selected, submit } = useGallery();
  const { contentWidth, isTablet } = useLayout();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Crear un Intl.NumberFormat es caro; se construye una vez por locale y
  // moneda en vez de en cada render.
  const money = useMemo(
    () =>
      new Intl.NumberFormat(i18n.language, {
        style: "currency",
        currency: manifest?.gallery.currency ?? "USD",
      }),
    [i18n.language, manifest?.gallery.currency],
  );

  const onConfirm = useCallback(async () => {
    setPending(true);
    setError(null);
    const ok = await submit();
    setPending(false);
    if (ok) router.replace("/gallery");
    else setError(t("errors.generic"));
  }, [submit, t]);

  if (!manifest) return null;

  const { gallery } = manifest;
  const count = selected.size;
  const limit = gallery.selectionLimit;
  const extras = limit === null ? 0 : Math.max(0, count - limit);
  const price = gallery.extraPhotoPriceCents;

  // En el orden de la galería, que es el que ve el fotógrafo.
  const codes = manifest.photos
    .filter((photo) => selected.has(photo.id) && photo.code)
    .map((photo) => photo.code);

  const description =
    extras > 0 && price !== null
      ? t("gallery.confirmDescriptionExtras", {
          count,
          extras,
          price: money.format(price / 100),
        })
      : t("gallery.confirmDescription", { count });

  return (
    <SafeAreaView style={styles.safe}>
      {/* Con muchas favoritas la lista de códigos crece: se desplaza en vez
          de empujar los botones fuera de la pantalla. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { maxWidth: contentWidth },
          isTablet && styles.centered,
        ]}
      >
        <Text style={styles.title} accessibilityRole="header">
          {t("gallery.confirmTitle")}
        </Text>
        <Text style={styles.body}>{description}</Text>
        {codes.length > 0 ? (
          <View style={styles.codes}>
            <Text style={styles.codesTitle}>{t("gallery.selectedCodes")}</Text>
            <Text style={styles.codesList} selectable>
              {codes.join(", ")}
            </Text>
            <Text style={styles.codesHint}>{t("gallery.selectedCodesHint")}</Text>
          </View>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button
          label={t("gallery.submit")}
          onPress={() => void onConfirm()}
          loading={pending}
          disabled={count === 0}
        />
        <Button
          label={t("gallery.cancel")}
          variant="ghost"
          onPress={() => router.back()}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.canvas,
    paddingHorizontal: spacing.lg,
  },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    gap: spacing.md,
    width: "100%",
    paddingVertical: spacing.lg,
  },
  centered: { alignSelf: "center" },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: fontSize.md,
    color: colors.muted,
    lineHeight: 26,
  },
  codes: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  codesTitle: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
  },
  codesList: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
    letterSpacing: 0.9,
    lineHeight: 24,
  },
  codesHint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    lineHeight: 18,
    color: colors.muted,
  },
  error: {
    fontFamily: fonts.sans,
    color: colors.destructive,
    fontSize: fontSize.sm,
  },
  actions: { gap: spacing.sm, paddingBottom: spacing.lg },
});
