import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Check, Plus, X } from "lucide-react-native";

import {
  createAppointmentType,
  deleteAppointmentType,
  listAppointmentTypes,
  updateAppointmentType,
  type AppointmentType,
} from "@/api/studio";
import { Button } from "@/components/button";
import { StudioModal } from "@/components/studio/studio-modal";
import {
  ActionRow,
  Field,
  IconButton,
  LoadingState,
  MessageState,
  Notice,
  ScreenHeader,
  NO_AUTOFILL,
} from "@/components/studio/ui";
import { rememberTypes } from "@/lib/studio/appointment-cache";
import { confirmAction } from "@/lib/studio/confirm";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { APPOINTMENT_COLORS, colors, fonts, fontSize, radius, serifTracking, spacing } from "@/lib/theme";

type Draft = { id: string | null; name: string; color: string };

/** Tipos de cita con su color (Boda, Sesión, Entrega…). */
export default function StudioTypesScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const insets = useSafeAreaInsets();
  const { data, setData, error, loading, reload } = useResource(async () => {
    const result = await listAppointmentTypes();
    rememberTypes(result.types);
    return result;
  }, "types");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  const types = [...(data?.types ?? [])].sort((a, b) => a.position - b.position);

  const replaceTypes = useCallback(
    (next: AppointmentType[]) => {
      rememberTypes(next);
      setData({ types: next });
    },
    [setData],
  );

  const save = useCallback(async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (name.length < 1) {
      setDraftError(t("studio.types.nameRequired"));
      return;
    }
    setPending(true);
    setDraftError(null);
    try {
      if (draft.id) {
        const { type } = await updateAppointmentType(draft.id, { name, color: draft.color });
        replaceTypes(types.map((item) => (item.id === type.id ? type : item)));
      } else {
        const position = types.reduce((max, item) => Math.max(max, item.position + 1), 0);
        const { type } = await createAppointmentType({ name, color: draft.color, position });
        replaceTypes([...types, type]);
      }
      setDraft(null);
    } catch (cause) {
      setDraftError(errorText(cause));
    } finally {
      setPending(false);
    }
  }, [draft, types, replaceTypes, errorText, t]);

  const remove = useCallback(
    (type: AppointmentType) => {
      confirmAction({
        title: t("studio.types.deleteTitle"),
        message: t("studio.types.deleteBody", { name: type.name }),
        confirm: t("studio.types.delete"),
        cancel: t("studio.common.cancel"),
        destructive: true,
        onConfirm: () => {
            setPending(true);
            deleteAppointmentType(type.id)
              .then(() => {
                replaceTypes(types.filter((item) => item.id !== type.id));
                setDraft(null);
              })
              .catch((cause) => setDraftError(errorText(cause)))
              .finally(() => setPending(false));
        },
      });
    },
    [types, replaceTypes, errorText, t],
  );

  const header = (
    <ScreenHeader
      title={t("studio.types.title")}
      subtitle={t("studio.types.hint")}
      back
      right={
        <IconButton
          icon={Plus}
          label={t("studio.types.new")}
          onPress={() => {
            setDraftError(null);
            setDraft({ id: null, name: "", color: APPOINTMENT_COLORS[types.length % APPOINTMENT_COLORS.length] });
          }}
        />
      }
    />
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        {header}
        <View style={styles.body}>
          {loading ? (
            <LoadingState />
          ) : !data ? (
            <MessageState
              title={t("studio.errors.loadTitle")}
              body={errorText(error)}
              actionLabel={t("studio.common.retry")}
              onAction={() => void reload()}
            />
          ) : types.length === 0 ? (
            <MessageState title={t("studio.types.emptyTitle")} body={t("studio.types.empty")} />
          ) : (
            <View style={styles.list}>
              {types.map((type) => (
                <ActionRow
                  key={type.id}
                  label={type.name}
                  hint={t("studio.types.editHint")}
                  onPress={() => {
                    setDraftError(null);
                    setDraft({ id: type.id, name: type.name, color: type.color });
                  }}
                  right={<View style={[styles.swatchSmall, { backgroundColor: type.color }]} />}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      <StudioModal visible={draft !== null} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        <Pressable
          style={styles.scrim}
          accessibilityRole="button"
          accessibilityLabel={t("studio.common.close")}
          onPress={() => setDraft(null)}
        />
        {draft ? (
          <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle} accessibilityRole="header">
                {draft.id ? t("studio.types.edit") : t("studio.types.new")}
              </Text>
              <IconButton icon={X} label={t("studio.common.close")} onPress={() => setDraft(null)} />
            </View>
            <Field
              label={t("studio.types.name")}
              value={draft.name}
              onChangeText={(name) => setDraft({ ...draft, name })}
              maxLength={60}
              {...NO_AUTOFILL}
            />
            <Text style={styles.label}>{t("studio.types.color")}</Text>
            <View style={styles.palette} accessibilityRole="radiogroup">
              {APPOINTMENT_COLORS.map((color, index) => {
                const selected = draft.color.toLowerCase() === color;
                return (
                  <Pressable
                    key={color}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={t("studio.types.colorN", { n: index + 1 })}
                    onPress={() => setDraft({ ...draft, color })}
                    style={[styles.swatch, { backgroundColor: color }, selected && styles.swatchSelected]}
                  >
                    {selected ? <Check size={20} color={colors.onPrimary} strokeWidth={2} /> : null}
                  </Pressable>
                );
              })}
            </View>
            {draftError ? <Notice tone="error" text={draftError} /> : null}
            <Button label={t("studio.common.save")} onPress={() => void save()} loading={pending} />
            {draft.id ? (
              <Button
                label={t("studio.types.delete")}
                variant="ghost"
                disabled={pending}
                onPress={() => {
                  const type = types.find((item) => item.id === draft.id);
                  if (type) remove(type);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </StudioModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg },
  list: { borderTopWidth: 1, borderTopColor: colors.foreground },
  swatchSmall: { width: 20, height: 20, borderRadius: 10 },
  scrim: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.foreground,
  },
  sheetTitle: {
    fontFamily: fonts.serif,
    fontSize: 26,
    letterSpacing: serifTracking(26),
    color: colors.foreground,
  },
  label: { fontFamily: fonts.sansSemibold, fontSize: fontSize.sm, color: colors.foreground },
  palette: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  swatch: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  swatchSelected: { borderWidth: 3, borderColor: colors.canvas, outlineWidth: 2, outlineColor: colors.foreground },
});
