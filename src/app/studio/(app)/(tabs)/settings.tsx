import { useCallback, useContext, useEffect, useState } from "react";
import { AppState, Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import Constants from "expo-constants";
import { useTranslation } from "react-i18next";
import { BellRing, KeyRound, LogOut } from "lucide-react-native";

import {
  getNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferences,
  type PreferencesPatch,
} from "@/api/studio";
import { TimePickerSheet, PickerButton } from "@/components/studio/pickers";
import { LockForClient } from "@/components/studio/studio-modal";
import {
  ActionRow,
  InfoRow,
  LoadingState,
  MessageState,
  Notice,
  ScreenHeader,
  Section,
  ToggleRow,
} from "@/components/studio/ui";
import { setMode } from "@/lib/mode";
import {
  authenticate,
  biometricsAvailable,
  biometricsEnabled,
  setBiometricsEnabled,
  useBiometricKind,
} from "@/lib/studio/biometrics";
import { enablePush, getPushStatus, type PushStatus } from "@/lib/studio/push";
import { useStudio } from "@/lib/studio/studio-context";
import { formatClock } from "@/lib/studio/format";
import { formatMinutes, parseHHMM } from "@/lib/studio/tz";
import { confirmAction } from "@/lib/studio/confirm";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { colors, fonts, fontSize, spacing } from "@/lib/theme";

/** «22:00» guardado → hora en el formato del idioma («10:00 PM» en inglés). */
function formatClockHHMM(value: string): string {
  const minutes = parseHHMM(value);
  return minutes === null ? value : formatClock(minutes);
}

type Kind = Exclude<keyof NotificationPreferences, "quietHours">;

const KINDS: Kind[] = [
  "selectionSubmitted",
  "extraPhotosRequested",
  "downloadActivity",
  "galleryActivity",
  "paymentRecorded",
  "appointmentReminder",
];

/** Estado del permiso de avisos del sistema; se relee al volver a la app. */
function usePushStatus() {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const refresh = useCallback(() => {
    getPushStatus()
      .then(setStatus)
      .catch((cause) => console.warn("No se pudo leer el permiso de avisos", cause));
  }, []);
  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
  return [status, setStatus] as const;
}

export default function StudioSettingsScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const lockForClient = useContext(LockForClient);
  const { me, signOut } = useStudio();
  const prefs = useResource(() => getNotificationPreferences(), "preferences");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"start" | "end" | null>(null);
  const [pushStatus, setPushStatus] = usePushStatus();
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const biometric = useBiometricKind();

  useEffect(() => {
    let active = true;
    Promise.all([biometricsAvailable(), biometricsEnabled()])
      .then(([available, enabled]) => {
        if (!active) return;
        setBioAvailable(available);
        setBioOn(enabled);
      })
      .catch((cause) => console.warn("No se pudo leer la biometría", cause));
    return () => {
      active = false;
    };
  }, []);

  /** `PUT` parcial con actualización optimista; si falla, vuelve atrás. */
  const update = useCallback(
    (patch: PreferencesPatch) => {
      const previous = prefs.data;
      if (!previous) return;
      const next = {
        ...previous,
        preferences: {
          ...previous.preferences,
          ...patch,
          quietHours: { ...previous.preferences.quietHours, ...patch.quietHours },
        },
      };
      prefs.setData(next);
      setSaveError(null);
      updateNotificationPreferences(patch)
        .then((saved) => prefs.setData(saved))
        .catch((cause) => {
          prefs.setData(previous);
          setSaveError(errorText(cause));
        });
    },
    [prefs, errorText],
  );

  const toggleBiometrics = useCallback(
    async (value: boolean) => {
      // Activarla exige pasarla una vez: así no se bloquea a quien no puede.
      if (value && !(await authenticate())) return;
      await setBiometricsEnabled(value);
      setBioOn(value);
    },
    [],
  );

  const confirmSignOut = useCallback(() => {
    confirmAction({
      title: t("studio.settings.signOutTitle"),
      message: t("studio.settings.signOutBody"),
      confirm: t("studio.settings.signOut"),
      cancel: t("studio.common.cancel"),
      destructive: true,
      onConfirm: () => void signOut(),
    });
  }, [signOut, t]);

  // Los ids de plan son de la base (`plans.id`); uno nuevo sin traducir se
  // muestra con mayúscula inicial en vez de en crudo.
  const planName = (id: string) =>
    t(`studio.settings.plans.${id}`, { defaultValue: id.charAt(0).toUpperCase() + id.slice(1) });

  const preferences = prefs.data?.preferences;
  const quiet = preferences?.quietHours;
  const zone = quiet?.timezone ?? prefs.data?.studioTimezone ?? me?.studio.timezone ?? "";

  const pushRow =
    pushStatus === "granted" ? (
      <InfoRow label={t("studio.push.status")} value={t("studio.push.on")} />
    ) : pushStatus === "denied" ? (
      <ActionRow
        icon={BellRing}
        label={t("studio.push.deniedTitle")}
        hint={t("studio.push.deniedHint")}
        onPress={() => void Linking.openSettings()}
      />
    ) : pushStatus === "token_in_use" ? (
      <Notice text={t("studio.push.tokenInUse")} />
    ) : pushStatus === "unavailable" ? (
      <Notice text={t("studio.push.unavailable")} />
    ) : pushStatus === "failed" ? (
      <ActionRow
        icon={BellRing}
        label={t("studio.push.failedTitle")}
        hint={t("studio.push.failedHint")}
        onPress={() => {
          enablePush()
            .then(setPushStatus)
            .catch((cause) => console.warn("No se pudieron activar los avisos", cause));
        }}
      />
    ) : pushStatus === "unsupported" ? (
      <InfoRow label={t("studio.push.status")} value={t("studio.push.unsupported")} />
    ) : (
      <ActionRow
        icon={BellRing}
        label={t("studio.push.enable")}
        hint={t("studio.push.inviteBody")}
        onPress={() => {
          enablePush()
            .then(setPushStatus)
            .catch((cause) => console.warn("No se pudieron activar los avisos", cause));
        }}
      />
    );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title={t("studio.settings.title")} />
        <View style={styles.body}>
          <Section title={t("studio.settings.account")}>
            <InfoRow label={t("studio.settings.studio")} value={me?.studio.name ?? ""} />
            <InfoRow label={t("studio.settings.email")} value={me?.user.email ?? ""} />
            <InfoRow label={t("studio.settings.plan")} value={me ? planName(me.plan.id) : ""} />
          </Section>

          <Section title={t("studio.settings.notifications")}>
            {pushRow}
            {prefs.loading ? (
              <LoadingState />
            ) : !preferences || !quiet ? (
              <MessageState
                title={t("studio.errors.loadTitle")}
                body={errorText(prefs.error)}
                actionLabel={t("studio.common.retry")}
                onAction={() => void prefs.reload()}
              />
            ) : (
              <>
                {KINDS.map((kind) => {
                  // Un backend anterior a galleryActivity no la devuelve: su
                  // fila se oculta en vez de enseñar un interruptor apagado
                  // cuyo PUT probablemente falle.
                  if (
                    kind === "galleryActivity" &&
                    typeof preferences.galleryActivity !== "boolean"
                  ) {
                    return null;
                  }
                  return (
                    <ToggleRow
                      key={kind}
                      label={t(`studio.settings.kinds.${kind}`)}
                      hint={t(`studio.settings.kindHints.${kind}`)}
                      value={preferences[kind]}
                      onChange={(value) => update({ [kind]: value })}
                    />
                  );
                })}
                <ToggleRow
                  label={t("studio.settings.quietHours")}
                  hint={t("studio.settings.quietHoursHint")}
                  value={quiet.enabled}
                  onChange={(enabled) => update({ quietHours: { enabled } })}
                />
                {quiet.enabled ? (
                  <View style={styles.quiet}>
                    <View style={styles.row}>
                      <PickerButton
                        label={t("studio.settings.quietStart")}
                        value={formatClockHHMM(quiet.start)}
                        onPress={() => setPicker("start")}
                      />
                      <PickerButton
                        label={t("studio.settings.quietEnd")}
                        value={formatClockHHMM(quiet.end)}
                        onPress={() => setPicker("end")}
                      />
                    </View>
                    <Text style={styles.hint}>{t("studio.agenda.timezone", { zone })}</Text>
                  </View>
                ) : null}
              </>
            )}
            {saveError ? <Notice tone="error" text={saveError} /> : null}
          </Section>

          {bioAvailable ? (
            <Section title={t("studio.settings.security")}>
              <ToggleRow
                label={
                  biometric === "generic"
                    ? t("studio.settings.biometrics")
                    : t(`studio.settings.biometricsBy.${biometric}`)
                }
                hint={t("studio.settings.biometricsHint")}
                value={bioOn}
                onChange={(value) => void toggleBiometrics(value)}
              />
            </Section>
          ) : null}

          <Section title={t("studio.settings.other")}>
            <ActionRow
              icon={KeyRound}
              label={t("studio.settings.openClient")}
              hint={t("studio.settings.openClientHint")}
              onPress={() => {
                lockForClient();
                void setMode("client");
                router.push("/access");
              }}
            />
            <ActionRow
              icon={LogOut}
              label={t("studio.settings.signOut")}
              tint={colors.destructive}
              onPress={confirmSignOut}
            />
          </Section>

          <Text style={styles.version}>
            {t("studio.settings.version", { version: Constants.expoConfig?.version ?? "" })}
          </Text>
        </View>
      </ScrollView>

      {quiet ? (
        <>
          <TimePickerSheet
            visible={picker === "start"}
            value={parseHHMM(quiet.start) ?? 22 * 60}
            step={30}
            title={t("studio.settings.quietStart")}
            onClose={() => setPicker(null)}
            onChange={(minutes) => update({ quietHours: { start: formatMinutes(minutes) } })}
          />
          <TimePickerSheet
            visible={picker === "end"}
            value={parseHHMM(quiet.end) ?? 8 * 60}
            step={30}
            title={t("studio.settings.quietEnd")}
            onClose={() => setPicker(null)}
            onChange={(minutes) => update({ quietHours: { end: formatMinutes(minutes) } })}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.xl },
  quiet: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  row: { flexDirection: "row", gap: spacing.md },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.xs, color: colors.muted },
  version: { fontFamily: fonts.sans, fontSize: fontSize.xs, color: colors.muted, textAlign: "center" },
});
