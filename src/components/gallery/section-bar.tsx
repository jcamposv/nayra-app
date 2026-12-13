import { memo, useCallback, useEffect, useRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type LayoutChangeEvent,
} from "react-native";
import { useTranslation } from "react-i18next";

import { colors, fonts, fontSize, radius, spacing } from "@/lib/theme";

export type SectionBarItem = { sectionId: string; title: string | null; count: number };

type Props = {
  items: SectionBarItem[];
  active: string | null;
  onSelect: (sectionId: string) => void;
};

/**
 * Barra de momentos: un chip por sección para saltar a ella. Marca la sección
 * que se está viendo y la mantiene a la vista al hacer scroll en la grilla.
 */
export const SectionBar = memo(function SectionBar({ items, active, onSelect }: Props) {
  const scroll = useRef<ScrollView>(null);
  const offsets = useRef(new Map<string, number>());

  useEffect(() => {
    if (!active) return;
    const x = offsets.current.get(active);
    if (x !== undefined) {
      scroll.current?.scrollTo({ x: Math.max(0, x - spacing.md), animated: true });
    }
  }, [active]);

  const onLayout = useCallback((sectionId: string, event: LayoutChangeEvent) => {
    offsets.current.set(sectionId, event.nativeEvent.layout.x);
  }, []);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      style={styles.bar}
      accessibilityRole="tablist"
    >
      {items.map((item) => (
        <SectionChip
          key={item.sectionId}
          item={item}
          active={item.sectionId === active}
          onSelect={onSelect}
          onLayout={onLayout}
        />
      ))}
    </ScrollView>
  );
});

const SectionChip = memo(function SectionChip({
  item,
  active,
  onSelect,
  onLayout,
}: {
  item: SectionBarItem;
  active: boolean;
  onSelect: (sectionId: string) => void;
  onLayout: (sectionId: string, event: LayoutChangeEvent) => void;
}) {
  const { t } = useTranslation();
  const title = item.title ?? t("sections.other");
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${title}, ${t("sections.count", { count: item.count })}`}
      onPress={() => onSelect(item.sectionId)}
      onLayout={(event) => onLayout(item.sectionId, event)}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  bar: { flexGrow: 0 },
  content: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  // 44 de alto como mínimo: objetivo táctil.
  chip: {
    minHeight: 44,
    minWidth: 44,
    maxWidth: 220,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  chipActive: { backgroundColor: colors.foreground, borderColor: colors.foreground },
  pressed: { opacity: 0.6 },
  label: {
    fontFamily: fonts.sansMedium,
    fontSize: fontSize.sm,
    color: colors.foreground,
  },
  labelActive: { color: colors.onPrimary },
});
