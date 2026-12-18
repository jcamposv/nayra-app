import { useCallback, useEffect, useRef, useState } from "react";

import { authenticate, biometricsEnabled, subscribeToBiometricPreference } from "@/lib/studio/biometrics";
import type { StudioResumeEvent } from "@/lib/studio/privacy-view";

const RELOCK_AFTER_MS = 60_000;

export function useBiometricLock(ready: boolean) {
  const [state, setState] = useState<{ locked: boolean | null; cycle: number }>({
    locked: null,
    cycle: 0,
  });
  const [enabled, setEnabled] = useState(true);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await authenticate()) setState((current) => ({ ...current, locked: false }));
    } catch (cause) {
      console.warn("Falló la biometría", cause);
    } finally {
      prompting.current = false;
    }
  }, []);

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
        setState({ locked: enabled, cycle: 0 });
      },
      () => {
        if (active) setState({ locked: true, cycle: 0 });
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const onResume = useCallback(({ nativeEvent: { cycle, awayMs } }: StudioResumeEvent) => {
    // El ciclo se confirma en el mismo render que oculta el Stack.
    setState((current) => ({
      cycle,
      locked: current.locked || (enabled && awayMs >= RELOCK_AFTER_MS),
    }));
  }, [enabled]);

  const { locked, cycle } = state;
  useEffect(() => {
    if (!ready || !locked) return;
    const frame = requestAnimationFrame(() => void unlock());
    return () => cancelAnimationFrame(frame);
  }, [ready, locked, cycle, unlock]);

  return { enabled, locked, cycle, onResume, unlock };
}
