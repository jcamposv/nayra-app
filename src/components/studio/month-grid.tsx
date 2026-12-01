import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatDayLong, weekdayInitials } from "@/lib/studio/format";
import { monthGrid, parseDateKey, type DateKey } from "@/lib/studio/tz";
import { colors, fonts, fontSize, radius } from "@/lib/theme";

type Props = {
  month: DateKey;
  selected: DateKey;
  today: DateKey;
  onSelect: (key: DateKey) => void;
  /** Colores de las citas de cada día (puntos bajo el número). */
  marks?: Record<DateKey, string[]>;
};

/** Retícula de seis semanas, de lunes a domingo. */
export const MonthGrid = memo(function MonthGrid({ month, selected, today, onSelect, marks }: Props) {
  const days = monthGrid(month);
  const current = parseDateKey(month).month;
  const initials = weekdayInitials();

  return (
    <View>
      <View style={styles.week} importantForAccessibility="no-hide-descendants">
        {initials.map((initial, i) => (
          <Text key={i} style={styles.initial} aria-hidden>
            {initial}
          </Text>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={styles.week}>
          {days.slice(row * 7, row * 7 + 7).map((key) => {
            const inMonth = parseDateKey(key).month === current;
            const isSelected = key === selected;
            const isToday = key === today;
            const dots = marks?.[key] ?? [];
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={
                  dots.length > 0 ? `${formatDayLong(key)}, ${dots.length}` : formatDayLong(key)
                }
                onPress={() => onSelect(key)}
                style={styles.cell}
              >
                <View
                  style={[
                    styles.dayCircle,
                    isToday && styles.today,
                    isSelected && styles.selected,
                  ]}
                >
                  <Text
                    style={[
                      styles.day,
                      !inMonth && styles.outside,
                      isSelected && styles.selectedText,
                    ]}
                  >
                    {parseDateKey(key).day}
                  </Text>
                </View>
                <View style={styles.dots}>
                  {dots.slice(0, 3).map((color, i) => (
                    <View key={i} style={[styles.dot, { backgroundColor: color }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  week: { flexDirection: "row" },
  initial: {
    flex: 1,
    textAlign: "center",
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.xs,
    color: colors.muted,
    paddingVertical: 6,
  },
  cell: { flex: 1, alignItems: "center", minHeight: 48, paddingTop: 2 },
  dayCircle: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  today: { borderWidth: 1, borderColor: colors.foreground },
  selected: { backgroundColor: colors.foreground },
  day: {
    fontFamily: fonts.sansMedium,
    fontSize: fontSize.sm,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  outside: { color: colors.muted },
  selectedText: { color: colors.onPrimary },
  dots: { flexDirection: "row", gap: 3, height: 6, marginTop: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
