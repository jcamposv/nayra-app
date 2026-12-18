import { useCallback, useEffect, useRef, useState } from "react";

import { authenticate, biometricsEnabled, subscribeToBiometricPreference } from "@/lib/studio/biometrics";
import { finishAuthentication, lockStudio, resumeStudio } from "@/lib/studio/lock-state";
import type { StudioResumeEvent } from "@/lib/studio/privacy-view";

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
    // El ciclo se confirma en el mismo render que oculta el Stack.
    setState((current) => resumeStudio(current, enabled, cycle, awayMs));
  }, [enabled]);

  // La vista nativa puede separarse bajo /access y perder el reloj.
  // Bloquear antes del push y esperar al regreso para pedir biometría.
  const leaving = useRef(false);
  const lockForClient = useCallback(() => {
    if (!enabled) return;
    leaving.current = true;
    setState(lockStudio);
  }, [enabled]);

  useEffect(() => {
    if (!ready) {
      leaving.current = false;
      return;
    }
    if (leaving.current || !locked) return;
    const frame = requestAnimationFrame(() => void unlock());
    return () => cancelAnimationFrame(frame);
  }, [ready, locked, unlock]);

  return { enabled, locked, cycle, onResume, unlock, lockForClient };
}
