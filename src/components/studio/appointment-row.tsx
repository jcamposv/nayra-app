import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Appointment, AppointmentType } from "@/api/studio";
import { formatTime } from "@/lib/studio/format";
import { colors, fonts, fontSize, NEUTRAL_TYPE_COLOR, spacing } from "@/lib/theme";

/** Una cita: barra con el color del tipo, hora en la zona del estudio y datos. */
export const AppointmentRow = memo(function AppointmentRow({
  appointment,
  type,
  timeZone,
  onOpen,
}: {
  appointment: Appointment;
  type: AppointmentType | undefined;
  timeZone: string;
  onOpen: (appointment: Appointment) => void;
}) {
  const { t } = useTranslation();
  const cancelled = appointment.status === "cancelled";
  const time = `${formatTime(appointment.startsAt, timeZone)}–${formatTime(appointment.endsAt, timeZone)}`;
  const response =
    appointment.clientResponse === "confirmed"
      ? t("studio.appointment.clientConfirmed")
      : appointment.clientResponse === "reschedule"
        ? t("studio.appointment.clientReschedule")
        : null;
  const details = [appointment.clientName, appointment.location].filter(Boolean).join(" · ");
  const a11y = [
    time,
    appointment.title,
    type?.name,
    details,
    cancelled ? t("studio.appointment.status.cancelled") : null,
    response,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => onOpen(appointment)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.bar, { backgroundColor: type?.color ?? NEUTRAL_TYPE_COLOR }]} />
      <View style={styles.text}>
        <Text style={styles.time}>{time}</Text>
        <Text style={[styles.title, cancelled && styles.cancelled]} numberOfLines={2}>
          {appointment.title}
        </Text>
        {type || details ? (
          <Text style={styles.meta} numberOfLines={1}>
            {[type?.name, details].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        {cancelled ? (
          <Text style={styles.status}>{t("studio.appointment.status.cancelled")}</Text>
        ) : response ? (
          <Text style={styles.status}>{response}</Text>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surface },
  bar: { width: 4, borderRadius: 2 },
  text: { flex: 1, gap: 2 },
  time: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.xs,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
  title: { fontFamily: fonts.sansSemibold, fontSize: fontSize.md, color: colors.foreground },
  cancelled: { textDecorationLine: "line-through", color: colors.muted },
  meta: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted },
  status: { fontFamily: fonts.sansMedium, fontSize: fontSize.xs, color: colors.foreground },
});
