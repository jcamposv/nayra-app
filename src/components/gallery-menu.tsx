import { memo } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Download, Images, LogOut, X } from "lucide-react-native";

import { ProtectedLine } from "@/components/protected-line";
import { colors, fonts, fontSize, radius, serifTracking, spacing } from "@/lib/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  onDownload: () => void;
  onSwitch: () => void;
  onExit: () => void;
};

type ItemProps = {
  icon: typeof Download;
  label: string;
  hint?: string;
  tint?: ColorValue;
  onPress: () => void;
};

function Item({ icon: Icon, label, hint, tint, onPress }: ItemProps) {
  const color = tint ?? colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
    >
      <Icon size={24} color={color} strokeWidth={1.25} />
      <View style={styles.itemText}>
        <Text style={[styles.itemLabel, { color }]}>{label}</Text>
        {hint ? <Text style={styles.itemHint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/**
 * Menú de la galería. Hoja inferior nativa: se cierra tocando fuera o con la
 * X, y el gesto de volver del sistema la cierra sola (`onRequestClose`).
 */
export const GalleryMenu = memo(function GalleryMenu({
  visible,
  onClose,
  onDownload,
  onSwitch,
  onExit,
}: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {/* Scrim: aísla la hoja del fondo y sirve de zona de descarte. */}
      <Pressable
        style={styles.scrim}
        accessibilityRole="button"
        accessibilityLabel={t("menu.close")}
        onPress={onClose}
      />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.grabber} />

        <View style={styles.header}>
          <Text style={styles.title}>{t("menu.title")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("menu.close")}
            onPress={onClose}
            hitSlop={12}
            style={styles.close}
          >
            <X size={24} color={colors.foreground} strokeWidth={1.25} />
          </Pressable>
        </View>

        <Item icon={Download} label={t("download.toggle")} onPress={onDownload} />
        <Item
          icon={Images}
          label={t("menu.switch")}
          hint={t("menu.switchHint")}
          onPress={onSwitch}
        />
        <Item
          icon={LogOut}
          label={t("menu.exit")}
          hint={t("menu.exitHint")}
          tint={colors.destructive}
          onPress={onExit}
        />

        <ProtectedLine
          text={t("protection.notice")}
          align="start"
          style={styles.note}
        />
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.foreground,
  },
  title: {
    fontFamily: fonts.serif,
    fontSize: 28,
    letterSpacing: serifTracking(28),
    color: colors.foreground,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  // Filas separadas por líneas de 1px, sin cajas.
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  // Solo color de fondo: no mueve los límites del elemento al pulsar.
  itemPressed: { backgroundColor: colors.surface },
  itemText: { flex: 1, gap: 2 },
  itemLabel: { fontFamily: fonts.sansSemibold, fontSize: fontSize.sm },
  itemHint: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    lineHeight: 18,
    color: colors.muted,
  },
  note: { paddingTop: spacing.md },
});
