import { useCallback, useContext, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

import { getToday } from "@/api/studio";
import { StudioContentVisible } from "@/components/studio/studio-modal";
import { useStudio } from "@/lib/studio/studio-context";
import type { TodayState } from "@/lib/studio/today";

export function useToday() {
  const { me, sessionCurrent } = useStudio();
  const visible = useContext(StudioContentVisible);
  const key = me ? `${me.user.id}:${me.studio.id}` : null;
  const [result, setResult] = useState<{ key: string; state: TodayState } | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    if (!key || !visible || !sessionCurrent()) return;
    if (inFlight.current) return inFlight.current;
    setLoading(true);
    const request = getToday().then((state) => {
      if (inFlight.current !== request || !sessionCurrent()) return;
      setResult({ key, state });
      setLoading(false);
    }).finally(() => {
      if (inFlight.current === request) inFlight.current = null;
    });
    inFlight.current = request;
    return request;
  }, [key, visible, sessionCurrent]);

  useFocusEffect(useCallback(() => {
    if (!visible) return;
    void refresh();
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && previous !== "active") void refresh();
      previous = state;
    });
    return () => {
      subscription.remove();
      inFlight.current = null;
    };
  }, [visible, refresh]));

  return { state: result?.key === key ? result?.state : undefined, loading: visible && loading, refresh };
}
