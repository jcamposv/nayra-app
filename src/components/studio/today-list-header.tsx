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
  const [started, setStarted] = useState(active);
  const [expired, setExpired] = useState(false);
  const [presented, setPresented] = useState(false);
  if (active && !started) setStarted(true);

  const showState = state && (presented || !expired || atTop);
  if (showState && !presented) setPresented(true);
  const showSkeleton = started && !state && !expired && !presented;

  useEffect(() => {
    if (!showSkeleton) return;
    const timer = setTimeout(() => setExpired(true), SKELETON_MS);
    return () => clearTimeout(timer);
  }, [showSkeleton]);

  if (showSkeleton) {
    return (
      <View style={styles.skeleton}>
        <ActivityIndicator
          color={colors.muted}
          accessibilityRole="progressbar"
          accessibilityLabel={t("studio.today.loading")}
        />
      </View>
    );
  }
  if (!showState) return null;
  return (
    <TodayCardBoundary result={state}>
      <TodayCard state={state} timeZone={timeZone} loading={loading} onRetry={onRetry} />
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
