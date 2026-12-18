import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, X } from "lucide-react-native";

import { MonthGrid } from "@/components/studio/month-grid";
import { StudioModal } from "@/components/studio/studio-modal";
import { IconButton } from "@/components/studio/ui";
import { formatClock, formatMonth } from "@/lib/studio/format";
import { addMonths, type DateKey } from "@/lib/studio/tz";
import { colors, fonts, fontSize, radius, serifTracking, spacing } from "@/lib/theme";

/**
 * Selectores propios de fecha y hora: los mismos en iOS, Android y web, con
 * el calendario de la agenda y franjas de 15 minutos, sin depender de un
 * módulo nativo más.
 */

function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <StudioModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={styles.scrim}
        accessibilityRole="button"
        accessibilityLabel={t("studio.common.close")}
        onPress={onClose}
      />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <IconButton icon={X} label={t("studio.common.close")} onPress={onClose} />
        </View>
        {children}
      </View>
    </StudioModal>
  );
}

export function DatePickerSheet({
  visible,
  value,
  today,
  title,
  onClose,
  onChange,
}: {
  visible: boolean;
  value: DateKey;
  today: DateKey;
  title: string;
  onClose: () => void;
  onChange: (key: DateKey) => void;
}) {
  const { t } = useTranslation();
  const [month, setMonth] = useState(value);
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View style={styles.monthBar}>
        <IconButton
          icon={ChevronLeft}
          label={t("studio.agenda.previous")}
          onPress={() => setMonth((m) => addMonths(m, -1))}
        />
        <Text style={styles.month}>{formatMonth(month)}</Text>
        <IconButton
          icon={ChevronRight}
          label={t("studio.agenda.next")}
          onPress={() => setMonth((m) => addMonths(m, 1))}
        />
      </View>
      <MonthGrid
        month={month}
        selected={value}
        today={today}
        onSelect={(key) => {
          onChange(key);
          onClose();
        }}
      />
    </Sheet>
  );
}

/** Franjas del día cada `step` minutos. */
const slots = (step: number) => Array.from({ length: (24 * 60) / step }, (_, i) => i * step);

export function TimePickerSheet({
  visible,
  value,
  title,
  step = 15,
  onClose,
  onChange,
}: {
  visible: boolean;
  value: number;
  title: string;
  step?: number;
  onClose: () => void;
  onChange: (minutes: number) => void;
}) {
  const options = slots(step);
  const initial = Math.max(0, options.findIndex((m) => m >= value) - 2);
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <FlatList
        data={options}
        style={styles.list}
        initialScrollIndex={initial}
        getItemLayout={(_, index) => ({ length: 52, offset: 52 * index, index })}
        keyExtractor={(m) => String(m)}
        renderItem={({ item }) => {
          const selected = item === value;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => {
                onChange(item);
                onClose();
              }}
              style={({ pressed }) => [styles.slot, pressed && styles.slotPressed]}
            >
              <Text style={[styles.slotText, selected && styles.slotSelected]}>
                {formatClock(item)}
              </Text>
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

/** Botón que muestra el valor y abre el selector. */
export function PickerButton({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        onPress={onPress}
        style={({ pressed }) => [styles.button, pressed && styles.slotPressed]}
      >
        <Text style={styles.buttonText}>{value}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    maxHeight: "80%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: spacing.sm,
    marginBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.foreground,
  },
  title: {
    fontFamily: fonts.serif,
    fontSize: 26,
    letterSpacing: serifTracking(26),
    color: colors.foreground,
    flex: 1,
  },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  month: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.md,
    color: colors.foreground,
    textTransform: "capitalize",
  },
  list: { maxHeight: 420 },
  slot: {
    height: 52,
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  slotPressed: { backgroundColor: colors.surface },
  slotText: {
    fontFamily: fonts.sansMedium,
    fontSize: fontSize.md,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  slotSelected: { fontFamily: fonts.sansSemibold, textDecorationLine: "underline" },
  field: { gap: spacing.xs, flex: 1 },
  label: { fontFamily: fonts.sansSemibold, fontSize: fontSize.sm, color: colors.foreground },
  button: {
    minHeight: 52,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.surface,
  },
  buttonText: { fontFamily: fonts.sans, fontSize: fontSize.md, color: colors.foreground },
});
