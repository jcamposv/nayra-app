import { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Palette, Plus } from "lucide-react-native";

import { listAppointments, StudioApiError, type Appointment, type AppointmentType } from "@/api/studio";
import { AppointmentRow } from "@/components/studio/appointment-row";
import { MonthGrid } from "@/components/studio/month-grid";
import {
  IconButton,
  LoadingState,
  MessageState,
  Notice,
  ScreenHeader,
  Segmented,
} from "@/components/studio/ui";
import { rememberAppointment, rememberTypes } from "@/lib/studio/appointment-cache";
import { formatDayLong, formatDayShort, formatMonth } from "@/lib/studio/format";
import { useStudio } from "@/lib/studio/studio-context";
import {
  addDays,
  addMonths,
  dateKeyInZone,
  daysForView,
  isDateKey,
  rangeForDays,
  type AgendaView,
  type DateKey,
} from "@/lib/studio/tz";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { colors, fonts, fontSize, NEUTRAL_TYPE_COLOR, spacing } from "@/lib/theme";

const VIEWS: AgendaView[] = ["day", "week", "month"];

/**
 * Agenda por día, semana y mes, pintada en la zona del estudio (`/me`), no
 * en la del teléfono.
 */
export default function StudioAgendaScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { me } = useStudio();
  const timeZone = me?.studio.timezone ?? "UTC";
  const params = useLocalSearchParams<{ date?: string; view?: string }>();
  const today = dateKeyInZone(new Date(), timeZone);
  const [view, setView] = useState<AgendaView>(
    VIEWS.includes(params.view as AgendaView) ? (params.view as AgendaView) : "day",
  );
  const [anchor, setAnchor] = useState<DateKey>(isDateKey(params.date) ? params.date : today);

  // Un aviso de «citas de mañana» con la agenda ya abierta trae otra fecha.
  const paramsKey = `${params.date}|${params.view}`;
  const [seenParams, setSeenParams] = useState(paramsKey);
  if (seenParams !== paramsKey) {
    setSeenParams(paramsKey);
    if (isDateKey(params.date)) setAnchor(params.date);
    if (VIEWS.includes(params.view as AgendaView)) setView(params.view as AgendaView);
  }

  const days = useMemo(() => daysForView(view, anchor), [view, anchor]);
  const range = useMemo(() => rangeForDays(days, timeZone), [days, timeZone]);
  const { data, error, loading, refreshing, reload, refresh } = useResource(
    () => listAppointments(range.from, range.to),
    `${range.from}|${range.to}`,
  );

  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void refresh();
    }, [refresh]),
  );

  const types = useMemo(() => {
    const map = new Map<string, AppointmentType>();
    for (const type of data?.types ?? []) map.set(type.id, type);
    return map;
  }, [data]);

  const byDay = useMemo(() => {
    const groups: Record<DateKey, Appointment[]> = {};
    const sorted = [...(data?.appointments ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    for (const appointment of sorted) {
      const key = dateKeyInZone(new Date(appointment.startsAt), timeZone);
      (groups[key] ??= []).push(appointment);
    }
    return groups;
  }, [data, timeZone]);

  const marks = useMemo(() => {
    const out: Record<DateKey, string[]> = {};
    for (const [key, list] of Object.entries(byDay)) {
      out[key] = list
        .filter((a) => a.status !== "cancelled")
        .map((a) => (a.typeId ? types.get(a.typeId)?.color : undefined) ?? NEUTRAL_TYPE_COLOR);
    }
    return out;
  }, [byDay, types]);

  const open = useCallback(
    (appointment: Appointment) => {
      rememberAppointment(appointment);
      rememberTypes(data?.types ?? []);
      router.push(`/studio/appointment/${appointment.id}`);
    },
    [data],
  );

  const create = useCallback(() => {
    rememberTypes(data?.types ?? []);
    router.push(`/studio/appointment/new?date=${anchor}`);
  }, [anchor, data]);

  const move = (direction: 1 | -1) =>
    setAnchor((key) =>
      view === "day" ? addDays(key, direction) : view === "week" ? addDays(key, 7 * direction) : addMonths(key, direction),
    );

  const title =
    view === "day"
      ? formatDayLong(anchor)
      : view === "week"
        ? `${formatDayShort(days[0])} – ${formatDayShort(days[6])}`
        : formatMonth(anchor);

  const header = (
    <ScreenHeader
      title={t("studio.agenda.title")}
      subtitle={t("studio.agenda.timezone", { zone: timeZone })}
      right={
        <View style={styles.headerActions}>
          <IconButton icon={Palette} label={t("studio.types.title")} onPress={() => router.push("/studio/types")} />
          <IconButton icon={Plus} label={t("studio.appointment.new")} onPress={create} />
        </View>
      }
    />
  );

  if (error instanceof StudioApiError && error.code === "module_disabled") {
    return (
      <View style={styles.root}>
        {header}
        <MessageState title={t("studio.agenda.disabledTitle")} body={t("studio.errors.moduleDisabled")} />
      </View>
    );
  }

  const renderList = (key: DateKey, showEmpty: boolean) => {
    const list = byDay[key] ?? [];
    if (list.length === 0) {
      return showEmpty ? <Text style={styles.empty}>{t("studio.agenda.empty")}</Text> : null;
    }
    return list.map((appointment) => (
      <AppointmentRow
        key={appointment.id}
        appointment={appointment}
        type={appointment.typeId ? types.get(appointment.typeId) : undefined}
        timeZone={timeZone}
        onOpen={open}
      />
    ));
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.foreground} />
        }
      >
        {header}
        <View style={styles.body}>
          <Segmented
            label={t("studio.agenda.view")}
            value={view}
            onChange={setView}
            options={VIEWS.map((value) => ({ value, label: t(`studio.agenda.views.${value}`) }))}
          />

          <View style={styles.nav}>
            <IconButton icon={ChevronLeft} label={t("studio.agenda.previous")} onPress={() => move(-1)} />
            <Text style={styles.navTitle} accessibilityRole="header" accessibilityLiveRegion="polite">
              {title}
            </Text>
            <IconButton icon={ChevronRight} label={t("studio.agenda.next")} onPress={() => move(1)} />
          </View>
          {anchor !== today ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAnchor(today)}
              style={styles.today}
            >
              <Text style={styles.todayText}>{t("studio.agenda.today")}</Text>
            </Pressable>
          ) : null}

          {error ? (
            <View style={styles.errorBlock}>
              <Notice tone="error" text={errorText(error)} />
              <Pressable accessibilityRole="button" onPress={() => void reload()} style={styles.today}>
                <Text style={styles.todayText}>{t("studio.common.retry")}</Text>
              </Pressable>
            </View>
          ) : null}

          {loading && !data ? (
            <LoadingState />
          ) : view === "month" ? (
            <>
              <MonthGrid month={anchor} selected={anchor} today={today} onSelect={setAnchor} marks={marks} />
              <View style={styles.list}>
                <Text style={styles.dayTitle}>{formatDayLong(anchor)}</Text>
                {renderList(anchor, true)}
              </View>
            </>
          ) : view === "week" ? (
            days.map((key) => (
              <View key={key} style={styles.list}>
                <Text style={[styles.dayTitle, key === today && styles.dayToday]}>{formatDayLong(key)}</Text>
                {renderList(key, true)}
              </View>
            ))
          ) : (
            <View style={styles.list}>{renderList(anchor, true)}</View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.md },
  headerActions: { flexDirection: "row" },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  navTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.md,
    color: colors.foreground,
    textTransform: "capitalize",
  },
  today: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.md },
  todayText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
  errorBlock: { gap: spacing.xs },
  list: { borderTopWidth: 1, borderTopColor: colors.foreground, paddingTop: spacing.sm },
  dayTitle: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.muted,
    textTransform: "capitalize",
    paddingBottom: spacing.xs,
  },
  dayToday: { color: colors.foreground },
  empty: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted, paddingVertical: spacing.sm },
});
