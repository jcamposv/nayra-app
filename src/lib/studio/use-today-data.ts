import { useCallback, useEffect, useRef, useState } from "react";
import { withinTimeout } from "../with-timeout.ts";
import { dateKeyInZone } from "./tz.ts";
import type { TodayState } from "./today.ts";

const REQUEST_TIMEOUT_MS = 30_000;

export function useTodayData(
  key: string | null,
  timeZone: string,
  active: boolean,
  sessionCurrent: () => boolean,
  load: () => Promise<TodayState>,
) {
  // El reloj cambia fuera del render. Actualizar el día desde la lectura
  // evita que el compilador lo memorice solo por la zona del estudio.
  const [result, setResult] = useState<{ key: string; day: string; state: TodayState } | null>(null);
  const [loadingFor, setLoadingFor] = useState<{ key: string | null; day: string }>(
    () => ({ key: null, day: dateKeyInZone(new Date(), timeZone) }),
  );
  const inFlight = useRef<{ key: string; day: string; request: Promise<void> } | null>(null);
  const refresh = useCallback(() => {
    if (!key || !active || !sessionCurrent()) return;
    const day = dateKeyInZone(new Date(), timeZone);
    if (inFlight.current?.key === key && inFlight.current.day === day) return inFlight.current.request;
    setLoadingFor({ key, day });
    // El tope libera la UI. El transporte puede terminar después, pero el
    // resultado de esa lectura ya no puede actualizar el estado.
    const request = withinTimeout(load(), REQUEST_TIMEOUT_MS, { kind: "failed" }).then((state) => {
      if (inFlight.current?.request !== request || !sessionCurrent()) return;
      const currentDay = dateKeyInZone(new Date(), timeZone);
      setResult((previous) => {
        if (state.kind === "failed" && previous?.key === key && previous.day === currentDay) {
          if (previous.state.kind === "hidden") return previous;
          if (previous.state.kind === "ready") {
            return { ...previous, state: { ...previous.state, outdated: true } };
          }
        }
        return { key, day, state };
      });
    }).finally(() => {
      if (inFlight.current?.request !== request) return;
      inFlight.current = null;
      setLoadingFor({ key: null, day: dateKeyInZone(new Date(), timeZone) });
    });
    inFlight.current = { key, day, request };
    return request;
  }, [key, timeZone, active, sessionCurrent, load]);

  useEffect(() => {
    void refresh();
    return () => {
      inFlight.current = null;
      setLoadingFor((previous) => ({ ...previous, key: null }));
    };
  }, [key, refresh]);

  const { day } = loadingFor;
  return {
    day,
    state: key && result?.key === key && result.day === day ? result.state : undefined,
    loading: active && key !== null && loadingFor.key === key,
    refresh,
  };
}
