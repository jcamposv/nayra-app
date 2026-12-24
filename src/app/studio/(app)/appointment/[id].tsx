import { useCallback, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { getLocales } from "expo-localization";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";

import {
  cancelAppointment,
  createAppointment,
  listAppointments,
  type Appointment,
  type AppointmentType,
  patchAppointment,
  StudioApiError,
  updateAppointment,
  type AppointmentInput,
  type Me,
} from "@/api/studio";
import { Button } from "@/components/button";
import { DatePickerSheet, PickerButton, TimePickerSheet } from "@/components/studio/pickers";
import {
  Chip,
  Field,
  IconButton,
  LoadingState,
  MessageState,
  Notice,
  ScreenHeader,
  Section,
  ToggleRow,
  NO_AUTOFILL,
} from "@/components/studio/ui";
import { recallAppointment, recallTypes } from "@/lib/studio/appointment-cache";
import {
  appointmentPatch,
  movesAppointment,
  optionalText,
  supportsPartialEdit,
  type AppointmentFields,
} from "@/lib/studio/appointment-patch";
import { formatClock, formatDayLong } from "@/lib/studio/format";
import {
  centsToInput,
  currencyCode,
  formatMoney,
  MAX_APPOINTMENT_AMOUNT,
  minorUnits,
  prepareAppointmentAmounts,
} from "@/lib/studio/money";
import { useStudio } from "@/lib/studio/studio-context";
import {
  addDays,
  dateKeyInZone,
  isDateKey,
  minutesInZone,
  zonedTimeToUtc,
  type DateKey,
} from "@/lib/studio/tz";
import { confirmAction, informThen } from "@/lib/studio/confirm";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, NEUTRAL_TYPE_COLOR, spacing } from "@/lib/theme";

type Picker = "date" | "start" | "end" | null;

/**
 * Crear (`id = new`) o editar una cita. Las horas se eligen en la zona del
 * estudio y se mandan en UTC. Se hace PATCH cuando el servidor admite
 * cambios parciales y PUT con los servidores anteriores.
 */
export default function StudioAppointmentScreen() {
  const { id, date, startsAt } = useLocalSearchParams<{ id: string; date?: string; startsAt?: string }>();
  const { me } = useStudio();
  if (!me) return <LoadingState />;
  const key = `${me.user.id}:${me.studio.id}:${id}`;
  if (id !== "new" && startsAt) return <AppointmentFromToday key={key} id={id} startsAt={startsAt} me={me} />;
  return (
    <AppointmentForm key={key} id={id} date={date} existing={id === "new" ? null : recallAppointment(id)} me={me} />
  );
}

function AppointmentFromToday({ id, startsAt, me }: { id: string; startsAt: string; me: Me }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { data, loading, error, reload } = useResource(async () => {
    const start = Date.parse(startsAt);
    if (!Number.isFinite(start)) return null;
    // La API no tiene GET /appointments/:id. Buscar alrededor del inicio
    // con el mismo endpoint de Agenda y comprobar el ID exacto.
    const result = await listAppointments(new Date(start - 60_000).toISOString(), new Date(start + 60_000).toISOString());
    const appointment = result.appointments.find((item) => item.id === id);
    return appointment ? { appointment, types: result.types } : null;
  }, `${me.user.id}:${me.studio.id}:${id}:${startsAt}`);

  const start = new Date(startsAt);
  const agendaDate = Number.isFinite(start.getTime())
    ? dateKeyInZone(start, me.studio.timezone)
    : undefined;

  if (data) return <AppointmentForm id={id} existing={data.appointment} availableTypes={data.types} me={me} />;
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("studio.today.appointmentTitle")} back />
      {loading ? <LoadingState /> : error ? (
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={errorText(error)}
          actionLabel={t("studio.common.retry")}
          onAction={reload}
        />
      ) : (
        <MessageState
          title={t("studio.today.appointmentUnavailable")}
          body={t("studio.today.appointmentMoved")}
          actionLabel={t("studio.today.openAgenda")}
          onAction={() => router.dismissTo({
            pathname: "/studio/agenda",
            params: { date: agendaDate, view: "day" },
          })}
        />
      )}
    </View>
  );
}

function AppointmentForm({ id, date, existing, availableTypes, me }: {
  id: string;
  date?: string;
  existing: Appointment | null;
  availableTypes?: AppointmentType[];
  me: Me;
}) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const { contentWidth } = useLayout();
  const timeZone = me.studio.timezone;
  const currentCurrency = currencyCode(me.studio.currency);
  const [currency] = useState(currentCurrency);
  const [keyboardSeparator] = useState(() => getLocales()[0]?.decimalSeparator);
  const finance = me.modules.finance;
  const isNew = id === "new";
  const mode = isNew ? "create" : existing && supportsPartialEdit(existing) ? "patch" : "replace";
  const moneyAvailable = currency !== null && currentCurrency !== null;
  const types = useMemo(() => availableTypes ?? recallTypes(), [availableTypes]);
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
  const [mapsUrl, setMapsUrl] = useState(existing?.mapsUrl ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [initialPrice] = useState(() => currency === null
    ? ""
    : centsToInput(existing?.priceCents ?? null, currency, i18n.language, keyboardSeparator));
  const [price, setPrice] = useState(initialPrice);
  const [deposit, setDeposit] = useState("");
  const amounts = useMemo(() => prepareAppointmentAmounts({
    currency, currentCurrency, finance, mode, price, initialPrice,
    previousPrice: existing?.priceCents ?? null, deposit,
  }), [currency, currentCurrency, finance, mode, price, initialPrice, existing?.priceCents, deposit]);
  const currencyBlocksSave = !amounts.ok && amounts.error === "currencyUnavailable";
  const currencyNotice = finance && !moneyAvailable
    ? t(currencyBlocksSave
      ? "studio.appointment.errors.currencyUnavailableReplace"
      : "studio.appointment.errors.currencyUnavailable")
    : null;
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

  const whenLabel = `${formatDayLong(day)}, ${formatClock(start)}`;

  // Si el fin es antes que el inicio, la cita termina al día siguiente.
  const endsNextDay = end < start;

  const submit = useCallback(async () => {
    setError(null);
    if (!amounts.ok && amounts.field === "currency") {
      setFieldErrors({});
      if (amounts.error !== "currencyUnavailable") setError(t("studio.appointment.errors.currencyChanged"));
      return;
    }
    const errors: Record<string, string> = {};
    if (title.trim().length < 2) errors.title = t("studio.appointment.errors.title");
    if (end === start) errors.end = t("studio.appointment.errors.end");
    const maps = optionalText(mapsUrl);
    if (maps !== null && !/^https:\/\//i.test(maps)) errors.mapsUrl = t("studio.appointment.errors.mapsUrl");
    if (!amounts.ok) {
      const displayCurrency = currency ?? "USD";
      const example = centsToInput(
        minorUnits(displayCurrency) === 0 ? 1500 : 150050, displayCurrency, i18n.language, keyboardSeparator,
      );
      errors[amounts.field] = t(`studio.appointment.errors.${amounts.error}`, {
        example,
        maximum: formatMoney(MAX_APPOINTMENT_AMOUNT, displayCurrency, i18n.language),
      });
    }
    setFieldErrors(errors);
    if (!amounts.ok || Object.keys(errors).length > 0) return;

    const startsAt = zonedTimeToUtc(day, start, timeZone).toISOString();
    const endsAt = zonedTimeToUtc(end > start ? day : addDays(day, 1), end, timeZone).toISOString();
    const fields: Partial<AppointmentFields> = {
      title: title.trim(),
      startsAt,
      endsAt,
      typeId,
      clientName: optionalText(clientName),
      clientEmail: optionalText(clientEmail),
      clientPhone: optionalText(clientPhone),
      location: optionalText(location),
      mapsUrl: maps,
      notes: optionalText(notes),
      ...amounts.fields,
    };

    const input: AppointmentInput = {
      title: title.trim(),
      startsAt,
      endsAt,
      typeId,
      clientName: fields.clientName ?? undefined,
      clientEmail: fields.clientEmail ?? undefined,
      clientPhone: fields.clientPhone ?? undefined,
      location: fields.location ?? undefined,
      mapsUrl: maps ?? undefined,
      notes: fields.notes ?? undefined,
      whenLabel,
      sendEmail,
      sendWhatsApp,
      ...amounts.fields,
    };

    /**
     * Editar. Con el backend nuevo (trae `mapsUrl`) va un `PATCH` con solo lo
     * que cambió, y `whenLabel` solo si se movió la cita. Con el anterior,
     * cuyo `PUT` reemplaza la cita entera, se manda completa como antes.
     */
    const save = async () => {
      if (isNew) return createAppointment(input);
      if (mode === "replace" || !existing) {
        const { mapsUrl: _legacy, ...full } = input;
        return updateAppointment(id, full);
      }
      const before: AppointmentFields = {
        title: existing.title,
        startsAt: existing.startsAt,
        endsAt: existing.endsAt,
        typeId: existing.typeId,
        clientName: existing.clientName,
        clientEmail: existing.clientEmail,
        clientPhone: existing.clientPhone,
        location: existing.location,
        mapsUrl: existing.mapsUrl ?? null,
        notes: existing.notes,
        priceCents: existing.priceCents,
      };
      const patch = appointmentPatch(before, fields);
      const notify = sendEmail || sendWhatsApp;
      if (Object.keys(patch).length === 0 && !notify) return { id, noticeHeld: false };
      return patchAppointment(id, {
        ...patch,
        sendEmail,
        sendWhatsApp,
        ...(movesAppointment(patch) ? { whenLabel } : {}),
      });
    };

    setPending(true);
    setError(null);
    try {
      const result = await save();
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
    title, end, start, day, currency, i18n.language, keyboardSeparator, amounts, isNew, mode, timeZone, typeId, clientName,
    clientEmail, clientPhone, location, mapsUrl, notes, whenLabel, sendEmail, sendWhatsApp, id,
    existing, t, close, errorText,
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
            {...NO_AUTOFILL}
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
                  value={formatClock(start)}
                  onPress={() => setPicker("start")}
                />
                <PickerButton
                  label={t("studio.appointment.end")}
                  value={formatClock(end)}
                  onPress={() => setPicker("end")}
                />
              </View>
              {endsNextDay ? (
                <Text style={styles.hint}>{t("studio.appointment.endsNextDay")}</Text>
              ) : null}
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
              <Field label={t("studio.appointment.location")} value={location} onChangeText={setLocation} {...NO_AUTOFILL} />
              <Field
                label={t("studio.appointment.mapsUrl")}
                value={mapsUrl}
                onChangeText={setMapsUrl}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                {...NO_AUTOFILL}
                placeholder="https://maps.app.goo.gl/…"
                error={fieldErrors.mapsUrl}
              />
              <Field label={t("studio.appointment.notes")} value={notes} onChangeText={setNotes} multiline {...NO_AUTOFILL} />
              {currencyNotice ? <Notice text={currencyNotice} /> : null}
              {finance ? (
                <>
                  <Field
                    label={moneyAvailable ? t("studio.appointment.price", { currency }) : t("studio.appointment.priceWithoutCurrency")}
                    value={moneyAvailable ? price : ""}
                    placeholder={moneyAvailable ? undefined : "—"}
                    editable={moneyAvailable}
                    onChangeText={setPrice}
                    keyboardType="decimal-pad"
                    {...NO_AUTOFILL}
                    error={moneyAvailable ? (fieldErrors.price ?? fieldErrors.priceCents) : undefined}
                    hint={currency && moneyAvailable && existing?.paidCents ? t("studio.appointment.paid", { amount: formatMoney(existing.paidCents, currency, i18n.language) }) : null}
                  />
                  {isNew ? (
                    <Field
                      label={moneyAvailable ? t("studio.appointment.deposit", { currency }) : t("studio.appointment.depositWithoutCurrency")}
                      value={moneyAvailable ? deposit : ""}
                      placeholder={moneyAvailable ? undefined : "—"}
                      editable={moneyAvailable}
                      onChangeText={setDeposit}
                      keyboardType="decimal-pad"
                    {...NO_AUTOFILL}
                      error={moneyAvailable ? (fieldErrors.deposit ?? fieldErrors.depositCents) : undefined}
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
            disabled={currencyBlocksSave}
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
          const duration = (end - start + 24 * 60) % (24 * 60) || 60;
          setStart(minutes);
          setEnd((minutes + duration) % (24 * 60));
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
