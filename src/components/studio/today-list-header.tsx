import { memo, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { TodayCard, TodayCardBoundary } from "@/components/studio/today-card";
import type { TodayState } from "@/lib/studio/today";
import { colors, spacing } from "@/lib/theme";

const SKELETON_MS = 4000;

export const TodayListHeader = memo(function TodayListHeader({
  active, day, state, timeZone, loading, atTop, onRetry,
}: {
  active: boolean;
  day: string;
  state: TodayState | undefined;
  timeZone: string;
  loading: boolean;
  atTop: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [expiredDay, setExpiredDay] = useState<string>();
  const [shown, setShown] = useState<{ day: string; value: TodayState | "skeleton" | undefined }>();
  const expired = expiredDay === day;
  const keptSkeleton = shown?.day === day && shown.value === "skeleton";
  const next = state ?? ((active || keptSkeleton) && !expired ? "skeleton" : undefined);

  // Al bajar se conserva la altura ya pintada. Si cambia el día, ese
  // espacio sigue ocupado pero las tareas de ayer quedan ocultas.
  if (atTop && (shown?.day !== day || shown.value !== next)) setShown({ day, value: next });
  const displayed = atTop ? next : shown?.value;
  const previousDay = !atTop && shown?.day !== day;

  const running = displayed === "skeleton" && !previousDay && !expired;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setExpiredDay(day), SKELETON_MS);
    return () => clearTimeout(timer);
  }, [day, running]);

  if (displayed === "skeleton") {
    return (
      <View style={styles.skeleton}>
        {active && !previousDay && !expired && !state ? <ActivityIndicator
          color={colors.muted}
          accessibilityRole="progressbar"
          accessibilityLabel={t("studio.today.loading")}
        /> : null}
      </View>
    );
  }
  if (!displayed || displayed.kind === "hidden") return null;
  return (
    <View
      style={previousDay ? styles.retainedSpace : undefined}
      pointerEvents={previousDay ? "none" : "auto"}
      accessibilityElementsHidden={previousDay}
      importantForAccessibility={previousDay ? "no-hide-descendants" : "auto"}
    >
      <TodayCardBoundary result={displayed}>
        <TodayCard state={displayed} timeZone={timeZone} loading={loading} onRetry={onRetry} />
      </TodayCardBoundary>
    </View>
  );
});

const styles = StyleSheet.create({
  retainedSpace: { opacity: 0 },
  skeleton: {
    height: 112,
    justifyContent: "center",
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
});
