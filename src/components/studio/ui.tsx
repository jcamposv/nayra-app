import { memo, useEffect, type ReactNode, type Ref } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronLeft, type LucideIcon } from "lucide-react-native";

import { Button } from "@/components/button";
import { colors, fonts, fontSize, radius, serifTracking, spacing } from "@/lib/theme";

/**
 * Piezas del modo fotógrafo, en el mismo lenguaje «Sala blanca» que el modo
 * cliente: titulares en serif, cartelas con línea de tinta arriba y filas
 * separadas por líneas de 1px, sin cajas ni sombras.
 */

const TITLE_MAX_SCALE = 1.5;
const SUBTITLE_MAX_SCALE = 2;

type HeaderProps = {
  title: string;
  subtitle?: string | null;
  back?: boolean;
  right?: ReactNode;
};

export const ScreenHeader = memo(function ScreenHeader({ title, subtitle, back, right }: HeaderProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.headerBar}>
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("studio.common.back")}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/studio"))}
            hitSlop={8}
            style={({ pressed }) => [styles.iconButton, styles.backButton, pressed && styles.pressed]}
          >
            <ChevronLeft size={24} color={colors.foreground} strokeWidth={1.25} />
          </Pressable>
        ) : null}
        <View style={styles.headerSpacer} />
        {right}
      </View>
      {/* Con texto muy grande (AX3) el titular y el nombre del estudio
          llenaban la primera pantalla y empujaban la lista fuera. Se topa
          cuánto crecen; el contenido sigue escalando entero. */}
      <Text
        style={styles.title}
        accessibilityRole="header"
        numberOfLines={2}
        maxFontSizeMultiplier={TITLE_MAX_SCALE}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.subtitle} numberOfLines={2} maxFontSizeMultiplier={SUBTITLE_MAX_SCALE}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
});

export function IconButton({
  icon: Icon,
  label,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Icon size={24} color={colors.foreground} strokeWidth={1.25} />
    </Pressable>
  );
}

/** Cartela: título pequeño con la línea de tinta debajo. */
export function Section({
  title,
  children,
  style,
}: {
  title?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.section, style]}>
      {title ? (
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

/** Fila «etiqueta — valor» de una cartela. */
export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={styles.infoRow} accessible>
      <Text style={styles.infoLabel}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? (
        <Text style={styles.infoValue}>{value}</Text>
      ) : (
        value
      )}
    </View>
  );
}

/** Fila tocable con icono, texto y pista. */
export function ActionRow({
  icon: Icon,
  label,
  hint,
  onPress,
  tint,
  right,
}: {
  icon?: LucideIcon;
  label: string;
  hint?: string | null;
  onPress: () => void;
  tint?: string;
  right?: ReactNode;
}) {
  const color = tint ?? colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint ?? undefined}
      onPress={onPress}
      style={({ pressed }) => [styles.actionRow, pressed && styles.rowPressed]}
    >
      {Icon ? <Icon size={22} color={color} strokeWidth={1.25} /> : null}
      <View style={styles.flex}>
        <Text style={[styles.actionLabel, { color }]}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function ToggleRow({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string | null;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.actionRow}>
      <View style={styles.flex}>
        <Text style={styles.actionLabel}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={hint ?? undefined}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.foreground, false: colors.border }}
        thumbColor={colors.canvas}
        ios_backgroundColor={colors.border}
        // react-native-web pinta el pulgar activo en verde por defecto, y la
        // marca no usa verde.
        {...(Platform.OS === "web" ? ({ activeThumbColor: colors.canvas } as object) : {})}
      />
    </View>
  );
}

/**
 * Para campos de texto libre que no son credenciales ni datos de contacto:
 * evita que iOS/Android rellenen el correo u otros datos de la cuenta.
 */
export const NO_AUTOFILL = {
  autoComplete: "off",
  textContentType: "none",
  importantForAutofill: "no",
} as const satisfies TextInputProps;

/** Campo con etiqueta visible: un placeholder desaparece al escribir. */
export function Field({
  label,
  error,
  hint,
  ref,
  ...input
}: TextInputProps & {
  label: string;
  error?: string | null;
  hint?: string | null;
  ref?: Ref<TextInput>;
}) {
  // `accessibilityRole="alert"` no anuncia nada por sí solo: en Android lo
  // hace la región viva del texto y en iOS hay que decirlo.
  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.muted}
        accessibilityLabel={label}
        accessibilityHint={hint ?? undefined}
        {...input}
        style={[
          styles.input,
          input.multiline && styles.inputMultiline,
          error ? styles.inputError : null,
          input.style,
        ]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Opciones excluyentes como grupo de radio accesible. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && styles.segmentSelected]}
          >
            <Text style={[styles.segmentLabel, selected && styles.segmentLabelSelected]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pastilla de opción (chips de días, usos, tipos). */
export function Chip({
  label,
  selected,
  onPress,
  color,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {color ? <View style={[styles.chipDot, { backgroundColor: color }]} /> : null}
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

export function LoadingState() {
  const { t } = useTranslation();
  return (
    <View style={styles.state} accessibilityLabel={t("studio.common.loading")}>
      <ActivityIndicator color={colors.foreground} />
    </View>
  );
}

export function MessageState({
  title,
  body,
  actionLabel,
  onAction,
}: {
  title: string;
  body?: string | null;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle} accessibilityRole="header">
        {title}
      </Text>
      {body ? <Text style={styles.stateBody}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="ghost" onPress={onAction} style={styles.stateAction} />
      ) : null}
    </View>
  );
}

/** Aviso en línea: error (destructivo) o advertencia (texto en tinta). */
export function Notice({ text, tone = "warning", announce = false }: {
  text: string;
  tone?: "warning" | "error";
  announce?: boolean;
}) {
  useEffect(() => {
    if (announce && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
  }, [announce, text]);
  return (
    <View style={[styles.notice, tone === "error" && styles.noticeError]} accessibilityRole="alert">
      <Text
        style={[styles.noticeText, tone === "error" && styles.noticeTextError]}
        accessibilityLiveRegion={announce ? "polite" : undefined}
      >{text}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  rowPressed: { backgroundColor: colors.surface },
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.canvas,
    gap: spacing.xs,
  },
  headerBar: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  headerSpacer: { flex: 1 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  backButton: { marginLeft: -spacing.sm, alignItems: "flex-start" },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  subtitle: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  section: { gap: spacing.sm },
  sectionTitle: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.xs,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
  },
  sectionBody: { borderTopWidth: 1, borderTopColor: colors.foreground },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  // La etiqueta no se encoge: con un valor largo se partía a media palabra
  // («Studi / o»). El que se parte en líneas es el valor.
  infoLabel: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    color: colors.muted,
    flexShrink: 0,
    maxWidth: "50%",
  },
  infoValue: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textAlign: "right",
    flexShrink: 1,
    fontVariant: ["tabular-nums"],
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  actionLabel: { fontFamily: fonts.sansSemibold, fontSize: fontSize.sm, color: colors.foreground },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.xs, lineHeight: 18, color: colors.muted },
  field: { gap: spacing.xs },
  label: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    lineHeight: 20,
    color: colors.foreground,
  },
  input: {
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.surface,
    fontFamily: fonts.sans,
    fontSize: fontSize.md,
    color: colors.foreground,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: "top" },
  inputError: { borderColor: colors.destructive },
  error: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.destructive },
  segmented: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: colors.foreground,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  segmentSelected: { backgroundColor: colors.foreground },
  segmentLabel: { fontFamily: fonts.sansMedium, fontSize: fontSize.sm, color: colors.foreground },
  segmentLabelSelected: { color: colors.onPrimary },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: { borderColor: colors.foreground, backgroundColor: colors.foreground },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipLabel: { fontFamily: fonts.sansMedium, fontSize: fontSize.sm, color: colors.foreground },
  chipLabelSelected: { color: colors.onPrimary },
  state: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
    gap: spacing.sm,
    minHeight: 240,
  },
  stateTitle: {
    fontFamily: fonts.serif,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: serifTracking(26),
    color: colors.foreground,
    textAlign: "center",
  },
  stateBody: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  stateAction: { marginTop: spacing.sm, alignSelf: "stretch" },
  notice: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderLeftWidth: 2,
    borderLeftColor: colors.warning,
  },
  noticeError: { borderLeftColor: colors.destructive },
  noticeText: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.foreground },
  noticeTextError: { color: colors.destructive },
});
