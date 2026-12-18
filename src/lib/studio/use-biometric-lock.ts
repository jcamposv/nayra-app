import { useCallback, useEffect, useRef, useState } from "react";

import { authenticate, biometricsEnabled, subscribeToBiometricPreference } from "@/lib/studio/biometrics";
import type { StudioResumeEvent } from "@/lib/studio/privacy-view";

const RELOCK_AFTER_MS = 60_000;

export function useBiometricLock(ready: boolean) {
  const [state, setState] = useState({
    locked: null as boolean | null,
    cycle: 0,
    lockCycle: 0,
  });
  const { locked, cycle, lockCycle } = state;
  const [enabled, setEnabled] = useState(true);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await authenticate()) {
        setState((current) => current.lockCycle === lockCycle ? { ...current, locked: false } : current);
      }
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
    // El ciclo se confirma en el mismo render que oculta el Stack.
    const relock = enabled && awayMs >= RELOCK_AFTER_MS;
    setState((current) => ({
      cycle,
      lockCycle: relock ? cycle : current.lockCycle,
      locked: relock ? true : current.locked,
    }));
  }, [enabled]);

  useEffect(() => {
    if (!ready || !locked) return;
    const frame = requestAnimationFrame(() => void unlock());
    return () => cancelAnimationFrame(frame);
  }, [ready, locked, unlock]);

  return { enabled, locked, cycle, onResume, unlock };
}
