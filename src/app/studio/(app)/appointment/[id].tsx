import { useCallback, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";

import {
  cancelAppointment,
  createAppointment,
  StudioApiError,
  updateAppointment,
  type AppointmentInput,
} from "@/api/studio";
import { Button } from "@/components/button";
import { DatePickerSheet, PickerButton, TimePickerSheet } from "@/components/studio/pickers";
import {
  Chip,
  Field,
  IconButton,
  MessageState,
  Notice,
  ScreenHeader,
  Section,
  ToggleRow,
} from "@/components/studio/ui";
import { recallAppointment, recallTypes } from "@/lib/studio/appointment-cache";
import { formatDayLong, formatMoney } from "@/lib/studio/format";
import { centsToInput, parseAmountToCents } from "@/lib/studio/money";
import { useStudio } from "@/lib/studio/studio-context";
import {
  dateKeyInZone,
  formatMinutes,
  isDateKey,
  minutesInZone,
  zonedTimeToUtc,
  type DateKey,
} from "@/lib/studio/tz";
import { confirmAction, informThen } from "@/lib/studio/confirm";
import { useErrorText } from "@/lib/studio/use-resource";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, NEUTRAL_TYPE_COLOR, spacing } from "@/lib/theme";

type Picker = "date" | "start" | "end" | null;

/**
 * Crear (`id = new`) o editar una cita. Las horas se eligen en la zona del
 * estudio y se mandan en UTC. `PUT` reemplaza la cita entera, así que se
 * manda todo lo que muestra el formulario.
 */
export default function StudioAppointmentScreen() {
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { me } = useStudio();
  const { contentWidth } = useLayout();
  const timeZone = me?.studio.timezone ?? "UTC";
  const currency = me?.studio.currency ?? "USD";
  const finance = me?.modules.finance ?? false;
  const isNew = id === "new";
  const existing = useMemo(() => (isNew ? null : recallAppointment(id)), [id, isNew]);
  const types = useMemo(() => recallTypes(), []);
  const today = dateKeyInZone(new Date(), timeZone);

  const initialDay: DateKey = existing
    ? dateKeyInZone(new Date(existing.startsAt), timeZone)
    : isDateKey(date)
      ? date
      : today;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [day, setDay] = useState<DateKey>(initialDay);
  const [start, setStart] = useState(existing ? minutesInZone(new Date(existing.startsAt), timeZone) : 10 * 60);
  const [end, setEnd] = useState(existing ? minutesInZone(new Date(existing.endsAt), timeZone) : 11 * 60);
  const [typeId, setTypeId] = useState<string | null>(existing?.typeId ?? null);
  const [clientName, setClientName] = useState(existing?.clientName ?? "");
  const [clientEmail, setClientEmail] = useState(existing?.clientEmail ?? "");
  const [clientPhone, setClientPhone] = useState(existing?.clientPhone ?? "");
  const [location, setLocation] = useState(existing?.location ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [price, setPrice] = useState(centsToInput(existing?.priceCents ?? null));
  const [deposit, setDeposit] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [picker, setPicker] = useState<Picker>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/studio/agenda");
  }, []);

  const whenLabel = `${formatDayLong(day)}, ${formatMinutes(start)}`;

  const submit = useCallback(async () => {
    const errors: Record<string, string> = {};
    if (title.trim().length < 2) errors.title = t("studio.appointment.errors.title");
    if (end <= start) errors.end = t("studio.appointment.errors.end");
    const priceCents = finance ? parseAmountToCents(price) : null;
    const depositCents = finance && isNew ? parseAmountToCents(deposit) : null;
    if (Number.isNaN(priceCents)) errors.price = t("studio.appointment.errors.amount");
    if (Number.isNaN(depositCents)) errors.deposit = t("studio.appointment.errors.amount");
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const input: AppointmentInput = {
      title: title.trim(),
      startsAt: zonedTimeToUtc(day, start, timeZone).toISOString(),
      endsAt: zonedTimeToUtc(day, end, timeZone).toISOString(),
      typeId,
      clientName: clientName.trim() || undefined,
      clientEmail: clientEmail.trim() || undefined,
      clientPhone: clientPhone.trim() || undefined,
      location: location.trim() || undefined,
      notes: notes.trim() || undefined,
      whenLabel,
      sendEmail,
      sendWhatsApp,
      ...(finance ? { priceCents } : {}),
      // El anticipo se registra como pago: solo al crear, para no duplicarlo.
      ...(finance && isNew ? { depositCents } : {}),
    };

    setPending(true);
    setError(null);
    try {
      const result = isNew ? await createAppointment(input) : await updateAppointment(id, input);
      const warnings = [
        result.noticeHeld ? t("studio.appointment.noticeHeld") : null,
        "depositFailed" in result && result.depositFailed ? t("studio.appointment.depositFailed") : null,
      ].filter(Boolean);
      if (warnings.length > 0) {
        informThen(t("studio.appointment.saved"), warnings.join("\n\n"), close);
      } else {
        close();
      }
    } catch (cause) {
      if (cause instanceof StudioApiError && cause.fields) {
        const mapped: Record<string, string> = {};
        for (const field of Object.keys(cause.fields)) {
          mapped[field] = t("studio.errors.invalidField");
        }
        setFieldErrors(mapped);
      }
      setError(errorText(cause));
    } finally {
      setPending(false);
    }
  }, [
    title, end, start, day, finance, price, deposit, isNew, timeZone, typeId, clientName,
    clientEmail, clientPhone, location, notes, whenLabel, sendEmail, sendWhatsApp, id, t,
    close, errorText,
  ]);

  const cancel = useCallback(() => {
    confirmAction({
      title: t("studio.appointment.cancelTitle"),
      message: t("studio.appointment.cancelBody"),
      confirm: t("studio.appointment.cancelConfirm"),
      cancel: t("studio.common.back"),
      destructive: true,
      onConfirm: () => {
          setPending(true);
          cancelAppointment(id, { sendEmail, sendWhatsApp, whenLabel })
            .then(close)
            .catch((cause) => setError(errorText(cause)))
            .finally(() => setPending(false));
      },
    });
  }, [id, sendEmail, sendWhatsApp, whenLabel, close, errorText, t]);

  const closeButton = <IconButton icon={X} label={t("studio.common.close")} onPress={close} />;

  if (!isNew && !existing) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("studio.appointment.edit")} right={closeButton} />
        <MessageState
          title={t("studio.errors.notFound")}
          actionLabel={t("studio.common.back")}
          onAction={close}
        />
      </View>
    );
  }

  const cancelled = existing?.status === "cancelled";

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          title={isNew ? t("studio.appointment.new") : t("studio.appointment.edit")}
          right={closeButton}
        />
        <View style={[styles.body, { maxWidth: contentWidth }]}>
          {cancelled ? <Notice text={t("studio.appointment.isCancelled")} /> : null}
          <Field
            label={t("studio.appointment.titleLabel")}
            value={title}
            onChangeText={setTitle}
            maxLength={120}
            error={fieldErrors.title}
          />

          <Section title={t("studio.appointment.when")}>
            <View style={styles.pad}>
              <PickerButton
                label={t("studio.appointment.date")}
                value={formatDayLong(day)}
                onPress={() => setPicker("date")}
              />
              <View style={styles.row}>
                <PickerButton
                  label={t("studio.appointment.start")}
                  value={formatMinutes(start)}
                  onPress={() => setPicker("start")}
                />
                <PickerButton
                  label={t("studio.appointment.end")}
                  value={formatMinutes(end)}
                  onPress={() => setPicker("end")}
                />
              </View>
              {fieldErrors.end || fieldErrors.endsAt ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {fieldErrors.end ?? fieldErrors.endsAt}
                </Text>
              ) : null}
              <Text style={styles.hint}>{t("studio.agenda.timezone", { zone: timeZone })}</Text>
            </View>
          </Section>

          <Section title={t("studio.appointment.type")}>
            <View style={[styles.chips, styles.pad]} accessibilityRole="radiogroup">
              <Chip
                label={t("studio.appointment.noType")}
                selected={typeId === null}
                onPress={() => setTypeId(null)}
                color={NEUTRAL_TYPE_COLOR}
              />
              {types.map((type) => (
                <Chip
                  key={type.id}
                  label={type.name}
                  color={type.color}
                  selected={typeId === type.id}
                  onPress={() => setTypeId(type.id)}
                />
              ))}
            </View>
            {fieldErrors.typeId ? <Text style={styles.error}>{fieldErrors.typeId}</Text> : null}
          </Section>

          <Section title={t("studio.appointment.client")}>
            <View style={styles.pad}>
              <Field label={t("studio.appointment.clientName")} value={clientName} onChangeText={setClientName} autoComplete="name" />
              <Field
                label={t("studio.appointment.clientEmail")}
                value={clientEmail}
                onChangeText={setClientEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                error={fieldErrors.clientEmail}
              />
              <Field
                label={t("studio.appointment.clientPhone")}
                value={clientPhone}
                onChangeText={setClientPhone}
                keyboardType="phone-pad"
                autoComplete="tel"
                error={fieldErrors.clientPhone}
              />
            </View>
          </Section>

          <Section title={t("studio.appointment.details")}>
            <View style={styles.pad}>
              <Field label={t("studio.appointment.location")} value={location} onChangeText={setLocation} />
              <Field label={t("studio.appointment.notes")} value={notes} onChangeText={setNotes} multiline />
              {finance ? (
                <>
                  <Field
                    label={t("studio.appointment.price", { currency })}
                    value={price}
                    onChangeText={setPrice}
                    keyboardType="decimal-pad"
                    error={fieldErrors.price ?? fieldErrors.priceCents}
                    hint={existing?.paidCents ? t("studio.appointment.paid", { amount: formatMoney(existing.paidCents, currency) }) : null}
                  />
                  {isNew ? (
                    <Field
                      label={t("studio.appointment.deposit", { currency })}
                      value={deposit}
                      onChangeText={setDeposit}
                      keyboardType="decimal-pad"
                      error={fieldErrors.deposit ?? fieldErrors.depositCents}
                      hint={t("studio.appointment.depositHint")}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          </Section>

          <Section title={t("studio.appointment.notify")}>
            <ToggleRow
              label={t("studio.codes.sendEmail")}
              value={sendEmail}
              onChange={setSendEmail}
              hint={clientEmail.trim() ? null : t("studio.appointment.needsEmail")}
              disabled={!clientEmail.trim()}
            />
            <ToggleRow
              label={t("studio.codes.sendWhatsApp")}
              value={sendWhatsApp}
              onChange={setSendWhatsApp}
              hint={clientPhone.trim() ? null : t("studio.appointment.needsPhone")}
              disabled={!clientPhone.trim()}
            />
          </Section>

          {error ? <Notice tone="error" text={error} /> : null}
          <Button
            label={pending ? t("studio.common.saving") : t("studio.common.save")}
            onPress={() => void submit()}
            loading={pending}
          />
          {!isNew && !cancelled ? (
            <Button label={t("studio.appointment.cancelAction")} variant="ghost" onPress={cancel} disabled={pending} />
          ) : null}
        </View>
      </ScrollView>

      <DatePickerSheet
        visible={picker === "date"}
        value={day}
        today={today}
        title={t("studio.appointment.date")}
        onClose={() => setPicker(null)}
        onChange={setDay}
      />
      <TimePickerSheet
        visible={picker === "start"}
        value={start}
        title={t("studio.appointment.start")}
        onClose={() => setPicker(null)}
        onChange={(minutes) => {
          // Mantiene la duración al mover el inicio.
          const duration = Math.max(15, end - start);
          setStart(minutes);
          setEnd(Math.min(24 * 60 - 15, minutes + duration));
        }}
      />
      <TimePickerSheet
        visible={picker === "end"}
        value={end}
        title={t("studio.appointment.end")}
        onClose={() => setPicker(null)}
        onChange={setEnd}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg, width: "100%", alignSelf: "center" },
  pad: { paddingTop: spacing.md, gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.xs, color: colors.muted },
  error: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.destructive },
});
