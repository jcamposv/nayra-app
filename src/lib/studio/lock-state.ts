export type LockState = {
  locked: boolean | null;
  cycle: number;
  lockCycle: number;
};

export function lockStudio(state: LockState): LockState {
  // También hay bloqueos sin ciclo nativo al pasar a modo cliente.
  return { ...state, locked: true, lockCycle: state.lockCycle + 1 };
}

export function resumeStudio(state: LockState, enabled: boolean, cycle: number, awayMs: number) {
  const next = { ...state, cycle };
  return enabled && awayMs >= 60_000 ? lockStudio(next) : next;
}

export function finishAuthentication(state: LockState, lockCycle: number, success: boolean) {
  return success && state.lockCycle === lockCycle ? { ...state, locked: false } : state;
}
