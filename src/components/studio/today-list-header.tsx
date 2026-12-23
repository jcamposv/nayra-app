import { memo, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { TodayCard, TodayCardBoundary } from "@/components/studio/today-card";
import type { TodayState } from "@/lib/studio/today";
import { colors, spacing } from "@/lib/theme";

const SKELETON_MS = 4000;

export const TodayListHeader = memo(function TodayListHeader({
  active, state, timeZone, loading, atTop, onRetry,
}: {
  active: boolean;
  state: TodayState | undefined;
  timeZone: string;
  loading: boolean;
  atTop: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [expired, setExpired] = useState(false);
  const [shown, setShown] = useState<TodayState | "skeleton" | undefined>();

  // Al bajar en Galerías se conserva el encabezado ya pintado, incluido el
  // espacio del esqueleto. Cambiar su altura ahí desplazaría filas tocables.
  const next = state ?? ((active || shown === "skeleton") && !expired ? "skeleton" : undefined);
  if (atTop && shown !== next) setShown(next);

  const running = shown === "skeleton" && !expired;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setExpired(true), SKELETON_MS);
    return () => clearTimeout(timer);
  }, [running]);

  if (shown === "skeleton") {
    return (
      <View style={styles.skeleton}>
        {active && !expired && !state ? <ActivityIndicator
          color={colors.muted}
          accessibilityRole="progressbar"
          accessibilityLabel={t("studio.today.loading")}
        /> : null}
      </View>
    );
  }
  if (!shown) return null;
  return (
    <TodayCardBoundary result={shown}>
      <TodayCard state={shown} timeZone={timeZone} loading={loading} onRetry={onRetry} />
    </TodayCardBoundary>
  );
});

const styles = StyleSheet.create({
  skeleton: {
    height: 112,
    justifyContent: "center",
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
});
