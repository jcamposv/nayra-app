import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { authenticate, biometricsEnabled, subscribeToBiometricPreference } from "@/lib/studio/biometrics";
import { useStudioRoute } from "@/lib/studio/studio-route";
import { allowConfirmations, invalidateConfirmations } from "@/lib/studio/confirm";
import { finishAuthentication, lockStudio, resumeStudio } from "@/lib/studio/lock-state";
import type { StudioResumeEvent } from "@/lib/studio/privacy-view";

export function useBiometricLock(sessionReady: boolean, sessionCurrent: () => boolean) {
  const { active, departures } = useStudioRoute();
  const ready = sessionReady && active;
  const [state, setState] = useState({
    locked: null as boolean | null,
    cycle: 0,
    lockCycle: 0,
  });
  const { locked, cycle, lockCycle } = state;
  const [enabled, setEnabled] = useState(true);
  const prompting = useRef(false);
  const [seen, setSeen] = useState(departures);
  // Resolver antes de pintar, también si la pantalla estuvo congelada.
  if (seen !== departures) {
    setSeen(departures);
    if (enabled) setState(lockStudio);
  }

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      const success = await authenticate();
      setState((current) => finishAuthentication(current, lockCycle, success));
    } catch (cause) {
      console.warn("Falló la biometría", cause);
    } finally {
      prompting.current = false;
    }
  }, [lockCycle]);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeToBiometricPreference((preference) => {
      active = false;
      setEnabled(preference);
    });
    biometricsEnabled().then(
      (enabled) => {
        if (!active) return;
        setEnabled(enabled);
        setState((current) => ({ ...current, locked: enabled }));
      },
      () => {
        if (active) setState((current) => ({ ...current, locked: true }));
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const onResume = useCallback(({ nativeEvent: { cycle, awayMs } }: StudioResumeEvent) => {
    invalidateConfirmations();
    // El ciclo se confirma en el mismo render que oculta el Stack.
    setState((current) => resumeStudio(current, enabled, cycle, awayMs));
  }, [enabled]);

  useLayoutEffect(() => {
    if (ready && locked === false) return allowConfirmations(sessionCurrent);
  }, [ready, locked, sessionCurrent, departures]);

  useEffect(() => {
    if (!ready || !locked) return;
    const frame = requestAnimationFrame(() => void unlock());
    return () => cancelAnimationFrame(frame);
  }, [ready, locked, unlock]);

  return { ready, enabled, locked, cycle, onResume, unlock };
}
