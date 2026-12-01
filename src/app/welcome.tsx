import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Camera, ChevronRight, KeyRound, type LucideIcon } from "lucide-react-native";

import { Logo } from "@/components/logo";
import { ProtectedLine } from "@/components/protected-line";
import { useLayout } from "@/lib/layout";
import { setMode } from "@/lib/mode";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

function Entry({
  icon: Icon,
  title,
  body,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={body}
      onPress={onPress}
      style={({ pressed }) => [styles.entry, pressed && styles.pressed]}
    >
      <Icon size={28} color={colors.foreground} strokeWidth={1.25} />
      <View style={styles.entryText}>
        <Text style={styles.entryTitle}>{title}</Text>
        <Text style={styles.entryBody}>{body}</Text>
      </View>
      <ChevronRight size={24} color={colors.foreground} strokeWidth={1.25} />
    </Pressable>
  );
}

/**
 * Las dos entradas de la app: el cliente con su código (sin cuenta) y el
 * fotógrafo con la cuenta de la web.
 */
export default function WelcomeScreen() {
  const { t } = useTranslation();
  const { contentWidth, isTablet } = useLayout();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: contentWidth },
          isTablet && styles.centered,
        ]}
      >
        <Logo size={72} layout="stack" />
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header">
            {t("welcome.title")}
          </Text>
          <Text style={styles.hint}>{t("welcome.hint")}</Text>
        </View>

        <View style={styles.list}>
          <Entry
            icon={KeyRound}
            title={t("welcome.client")}
            body={t("welcome.clientHint")}
            onPress={() => {
              void setMode("client");
              router.push("/access");
            }}
          />
          <Entry
            icon={Camera}
            title={t("welcome.studio")}
            body={t("welcome.studioHint")}
            onPress={() => {
              void setMode("studio");
              router.push("/studio");
            }}
          />
        </View>

        <ProtectedLine text={t("protection.notice")} align="start" style={styles.notice} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { flexGrow: 1, padding: spacing.lg, paddingTop: spacing.xl, width: "100%" },
  centered: { alignSelf: "center", justifyContent: "center" },
  heading: { gap: 12, paddingTop: spacing.xl },
  title: {
    fontFamily: fonts.serif,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: serifTracking(34),
    color: colors.foreground,
  },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.md, lineHeight: 26, color: colors.muted },
  list: { marginTop: spacing.xl, borderTopWidth: 1, borderTopColor: colors.foreground },
  entry: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 88,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surface },
  entryText: { flex: 1, gap: 4 },
  entryTitle: { fontFamily: fonts.sansSemibold, fontSize: fontSize.lg, color: colors.foreground },
  entryBody: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  notice: {
    marginTop: "auto",
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
