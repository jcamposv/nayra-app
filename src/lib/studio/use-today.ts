import { useContext, useEffect } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";

import { getToday } from "@/api/studio";
import { StudioContentVisible } from "@/components/studio/studio-modal";
import { useStudio } from "@/lib/studio/studio-context";
import { addDays, dateKeyInZone, zonedTimeToUtc } from "@/lib/studio/tz";
import { useTodayData } from "@/lib/studio/use-today-data";

export function useToday() {
  const { me, sessionCurrent, recovery } = useStudio();
  const visible = useContext(StudioContentVisible);
  const focused = useIsFocused();
  const key = me ? `${me.user.id}:${me.studio.id}` : null;
  const timeZone = me?.studio.timezone ?? "UTC";
  const active = visible && focused && key !== null;
  const { day, state, loading, refresh } = useTodayData(key, timeZone, active, sessionCurrent, getToday);

  useEffect(() => {
    if (active && recovery?.source === "network") void refresh();
  }, [active, recovery, refresh]);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    let previous = AppState.currentState;
    function scheduleMidnight() {
      clearTimeout(timer);
      const now = new Date();
      const day = dateKeyInZone(now, timeZone);
      const midnight = zonedTimeToUtc(addDays(day, 1), 0, timeZone);
      const delay = midnight.getTime() - now.getTime();
      timer = setTimeout(() => {
        if (dateKeyInZone(new Date(), timeZone) !== day) void refresh();
        scheduleMidnight();
      }, delay > 0 ? delay : 60_000);
    }
    if (previous === "active" || previous === null) scheduleMidnight();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && previous !== "active") {
        void refresh();
        scheduleMidnight();
      } else if (next !== "active") {
        clearTimeout(timer);
      }
      previous = next;
    });
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [active, refresh, timeZone]);

  return { day, state, loading, refresh, active, key };
}
