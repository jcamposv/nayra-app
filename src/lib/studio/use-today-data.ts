import { useCallback, useEffect, useRef, useState } from "react";
import { withinTimeout } from "../with-timeout.ts";
import type { TodayState } from "./today.ts";

const REQUEST_TIMEOUT_MS = 30_000;

export function useTodayData(
  key: string | null,
  active: boolean,
  sessionCurrent: () => boolean,
  load: () => Promise<TodayState>,
) {
  const [result, setResult] = useState<{ key: string; state: TodayState } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    if (!key || !active || !sessionCurrent()) return;
    if (inFlight.current) return inFlight.current;
    setLoadingKey(key);
    // El tope libera la UI. El transporte puede terminar después, pero el
    // resultado de esa lectura ya no puede actualizar el estado.
    const request = withinTimeout(load(), REQUEST_TIMEOUT_MS, { kind: "failed" }).then((state) => {
      if (inFlight.current !== request || !sessionCurrent()) return;
      setResult((previous) => state.kind === "failed" && previous?.key === key ? previous : { key, state });
    }).finally(() => {
      if (inFlight.current !== request) return;
      inFlight.current = null;
      setLoadingKey(null);
    });
    inFlight.current = request;
    return request;
  }, [key, active, sessionCurrent, load]);

  useEffect(() => {
    void refresh();
    return () => {
      inFlight.current = null;
      setLoadingKey(null);
    };
  }, [key, refresh]);

  return { state: key && result?.key === key ? result.state : undefined, loading: active && !!key && loadingKey === key, refresh };
}
