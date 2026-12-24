import * as Network from "expo-network";
import { AppState } from "react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { endStudioSession, getMe, recoverMfa, setStudioApiHandlers, StudioApiError, type Me } from "@/api/studio";
import i18n from "@/lib/i18n";
import { setMode } from "@/lib/mode";
import { inform } from "@/lib/studio/confirm";
import { createMfaFlow } from "@/lib/studio/mfa-flow";
import { observeStudioReconnect } from "@/lib/studio/network-recovery";
import { appIncluded } from "@/lib/studio/plan";
import { syncPushDevice, unregisterPushDevice } from "@/lib/studio/push";
import { hasSessionToLoad } from "@/lib/studio/errors";
import { getSupabase, isStudioConfigured } from "@/lib/studio/supabase";
import { withinTimeout } from "@/lib/with-timeout";

/**
 * Sesión del fotógrafo. Vive en el layout raíz para que el arranque y los
 * avisos sepan si hay sesión; el modo cliente no la usa.
 */

/**
 * `plan`: hay sesión, pero el plan (Gratis) no incluye la app. `mfa`: la
 * contraseña pasó y falta el código de la verificación en dos pasos; la
 * sesión todavía no sirve para nada más.
 */
export type StudioStatus =
  | "loading"
  | "signedOut"
  | "mfa"
  | "ready"
  | "blocked"
  | "plan"
  | "error";
export type BlockReason = "no_studio" | "email_unverified";

type StudioState = {
  status: StudioStatus;
  sessionCurrent: () => boolean;
  me: Me | null;
  blocked: BlockReason | null;
  /** Clave de texto del error que impidió cargar el perfil. */
  loadError: string | null;
  /** La sesión venció (refresh token inválido): el login lo explica. */
  expired: boolean;
  /** Último evento que permite reintentar las lecturas fallidas. */
  recovery: { source: "network" | "profile"; epoch: number } | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** Segundo paso: el código de 6 dígitos. Lanza `MfaError`. */
  verifyMfa: (code: string) => Promise<void>;
  /** Segundo paso sin el teléfono: el código de recuperación. Lanza `MfaError`. */
  recoverWithCode: (code: string) => Promise<void>;
  /** Vuelve al inicio de sesión desde el segundo paso. */
  cancelMfa: () => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
  /**
   * Vuelve a pedir `/me` sin quitar la pantalla del plan. `true`: la app
   * sigue sin acceso.
   */
  recheckPlan: () => Promise<boolean>;
};

/** Reintento del perfil sin red: 3 s, 6 s, 12 s… hasta 30 s. */
const RETRY_BASE_MS = 3_000;
const RETRY_MAX_MS = 30_000;

/** Espera máxima a que termine una salida anterior antes de un inicio nuevo. */
const LEAVE_WAIT_MS = 5_000;

/**
 * Segundo paso del inicio de sesión (ver `mfa-flow.ts`). Supabase se pide al
 * usarlo, no al importar: sin configurar, `getSupabase` lanza.
 */
const mfaFlow = createMfaFlow({
  auth: {
    listFactors: () => getSupabase().auth.mfa.listFactors(),
    challengeAndVerify: (params) => getSupabase().auth.mfa.challengeAndVerify(params),
    refreshSession: () => getSupabase().auth.refreshSession(),
    signOut: () => getSupabase().auth.signOut({ scope: "local" }),
  },
  recover: recoverMfa,
});

const StudioContext = createContext<StudioState | null>(null);

export function useStudio(): StudioState {
  const value = useContext(StudioContext);
  if (!value) throw new Error("useStudio fuera de StudioProvider");
  return value;
}

export function StudioProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<StudioStatus>(isStudioConfigured ? "loading" : "signedOut");
  const [me, setMe] = useState<Me | null>(null);
  const [blocked, setBlocked] = useState<BlockReason | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [recovery, setRecovery] = useState<StudioState["recovery"]>(null);
  // El perfil que se está pidiendo y la época de su sesión, o `null`.
  const loading = useRef<{ epoch: number; locked: Promise<boolean> } | null>(null);
  // La primera lectura de red puede adelantarse al fallo del arranque.
  // Sólo la misma sesión puede consumirla al terminar esa carga.
  const pendingConnection = useRef<number | null>(null);
  const retryProfile = useRef<(() => void) | null>(null);
  /**
   * El cierre en curso, o `null`: lo que venza entretanto no se avisa. Cada
   * cierre tiene el suyo, y el que ya no es el vigente (entró alguien, o hay
   * otro cierre) no toca nada más.
   */
  const signingOut = useRef<object | null>(null);

  /** `true` si el servidor confirma que el plan no incluye la app. */
  const fetchMe = useCallback(async (epoch: number): Promise<boolean> => {
    try {
      const profile = await getMe();
      // La sesión se cerró (o entró otra) con `/me` en el aire: ese perfil
      // ya no es de nadie.
      if (epoch !== mfaFlow.epoch()) return false;
      mfaFlow.profileLoaded();
      setMe(profile);
      setBlocked(null);
      setLoadError(null);
      // Sin la app en el plan, solo `/me` responde: ni push ni `recovery`
      // (las pantallas recargan cuando el plan vuelve a incluir la app).
      if (!appIncluded(profile)) {
        setStatus("plan");
        void setMode("studio");
        return true;
      }
      setStatus("ready");
      setRecovery({ source: "profile", epoch });
      void setMode("studio");
      // Cada arranque refresca el teléfono en el servidor (idioma, versión,
      // last_seen). Si falla, la app sigue: solo se pierden avisos.
      syncPushDevice().catch((cause) => {
        console.warn("No se pudo registrar el teléfono para avisos", cause);
      });
    } catch (cause) {
      if (epoch !== mfaFlow.epoch()) return false;
      if (cause instanceof StudioApiError) {
        if (cause.code === "no_studio" || cause.code === "email_unverified") {
          setBlocked(cause.code);
          setStatus("blocked");
          return false;
        }
        if (cause.code === "plan_required") {
          setStatus("plan");
          return true;
        }
        // El 401 ya lo resolvió `onUnauthorized`, y el segundo paso,
        // `onMfaRequired`.
        if (cause.code === "unauthorized" || cause.code === "mfa_required") return false;
        setLoadError(cause.code === "offline" ? "errors.offline" : "errors.generic");
      } else {
        console.error("No se pudo cargar el perfil del estudio", cause);
        setLoadError("errors.generic");
      }
      setStatus("error");
    }
    return false;
  }, []);

  // Con un `/me` de la misma sesión en camino, se espera ese.
  const checkAccess = useCallback((): Promise<boolean> => {
    const epoch = mfaFlow.epoch();
    if (loading.current?.epoch === epoch) return loading.current.locked;
    const locked = fetchMe(epoch).finally(() => {
      if (loading.current?.locked === locked) loading.current = null;
    });
    loading.current = { epoch, locked };
    return locked;
  }, [fetchMe]);

  const loadMe = useCallback(async () => {
    await checkAccess();
  }, [checkAccess]);

  // El token ya no se puede refrescar: sesión local fuera y al login.
  const expire = useCallback(() => {
    if (signingOut.current) return;
    mfaFlow.reset();
    setRecovery(null);
    setExpired(true);
    setMe(null);
    setStatus("signedOut");
    if (isStudioConfigured) {
      getSupabase()
        .auth.signOut({ scope: "local" })
        .catch((cause) => console.warn("No se pudo limpiar la sesión", cause));
    }
  }, []);

  useEffect(() => {
    setStudioApiHandlers({
      onUnauthorized: expire,
      onBlocked: (code) => {
        setBlocked(code);
        setStatus("blocked");
      },
      // Cualquier pantalla: la del plan va encima y `/me` trae el plan al día.
      onPlanRequired: () => {
        setStatus("plan");
        void loadMe();
      },
      onMfaRequired: mfaFlow.mfaRequired,
    });
    mfaFlow.setHandlers({
      loadProfile: loadMe,
      setStatus,
      expire,
      onRecovered: () =>
        inform(i18n.t("studio.mfa.recoveredTitle"), i18n.t("studio.mfa.recoveredBody")),
      warn: (code, status) => console.warn("Falló la verificación en dos pasos", code, status),
    });
  }, [expire, loadMe]);

  const onReconnect = useEffectEvent((initial: boolean) => {
    const offline = status === "error" && loadError === "errors.offline";
    if (initial && status === "loading") {
      pendingConnection.current = mfaFlow.epoch();
      return;
    }
    pendingConnection.current = null;
    if (initial && !offline) return;
    getSupabase().auth.notifyNetworkRestored();
    if (status === "ready" && recovery?.epoch === mfaFlow.epoch()) {
      setRecovery({ source: "network", epoch: recovery.epoch });
    }
    if (offline &&
        (AppState.currentState === "active" || AppState.currentState === null)) {
      retryProfile.current?.();
    }
  });

  useEffect(() => {
    if (!isStudioConfigured) return;
    const auth = getSupabase().auth;
    const stopObserving = observeStudioReconnect(Network, onReconnect, () => {
      pendingConnection.current = null;
    });
    let active = true;
    auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (hasSessionToLoad({ session: data.session, error })) void loadMe();
        else setStatus("signedOut");
      })
      .catch((cause) => {
        console.warn("No se pudo leer la sesión del fotógrafo", cause);
        if (active) setStatus("signedOut");
      });
    const { data } = auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        mfaFlow.reset();
        setRecovery(null);
        setMe(null);
        setStatus("signedOut");
      }
    });
    return () => {
      active = false;
      pendingConnection.current = null;
      stopObserving();
      data.subscription.unsubscribe();
    };
  }, [loadMe]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      endStudioSession();
      // Si se acaba de volver desde el código, ese cierre termina primero:
      // llegando después borraría la sesión nueva.
      await withinTimeout(mfaFlow.idle(), LEAVE_WAIT_MS, undefined);
      const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
      if (error) throw error;
      // Un cierre que siga esperando ya no habla de esta sesión.
      signingOut.current = null;
      mfaFlow.begin(data.user?.factors);
      setRecovery(null);
      setExpired(false);
      setStatus("loading");
      await loadMe();
    },
    [loadMe],
  );

  const cancelMfa = useCallback(() => {
    endStudioSession();
    return mfaFlow.cancel();
  }, []);

  const signOut = useCallback(async () => {
    endStudioSession();
    const closing = {};
    signingOut.current = closing;
    let current = false;
    try {
      mfaFlow.reset();
      setRecovery(null);
      // Primero el token de push: después ya no hay sesión para borrarlo.
      await unregisterPushDevice();
      // Si ya entró alguien, cerrar ahora se llevaría su sesión.
      if (signingOut.current !== closing) return;
      // `local`: cierra solo este teléfono, no la sesión de la web.
      const { error } = await getSupabase().auth.signOut({ scope: "local" });
      if (error) console.warn("No se pudo cerrar la sesión en el servidor", error);
    } finally {
      current = signingOut.current === closing;
      if (current) {
        // Otra vez: lo pedido durante las esperas tampoco debe avisar.
        endStudioSession();
        signingOut.current = null;
      }
    }
    if (!current) return;
    setMe(null);
    setBlocked(null);
    setStatus("signedOut");
    await setMode("client");
  }, []);

  const reload = useCallback(async () => {
    setStatus("loading");
    await loadMe();
  }, [loadMe]);

  // Sin red (o con el servidor caído) el perfil se reintenta solo, sin
  // pasar por la pantalla de carga: cada vez más espaciado y, además, al
  // volver a la app. Al cargar, `recovery` avisa a las pestañas.
  useEffect(() => {
    if (status === "loading") return;
    const connectedDuringLoad = pendingConnection.current === mfaFlow.epoch();
    pendingConnection.current = null;
    if (status !== "error") return;
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void loadMe().then(() => {
          if (cancelled) return;
          attempt += 1;
          schedule();
        });
      }, Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt));
    };
    schedule();
    const retryNow = () => {
      attempt = 0;
      void loadMe();
      schedule();
    };
    retryProfile.current = retryNow;
    if (connectedDuringLoad && loadError === "errors.offline") onReconnect(true);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retryNow();
    });
    return () => {
      cancelled = true;
      retryProfile.current = null;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [status, loadError, loadMe]);

  // Al volver a la app (quizá de mejorar el plan en la web), se mira de nuevo.
  useEffect(() => {
    if (status !== "plan") return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadMe();
    });
    return () => subscription.remove();
  }, [status, loadMe]);

  // La época es la del perfil, incluso si se renderiza mientras signOut
  // espera a que se elimine el token de push.
  const epoch = recovery?.epoch;
  const sessionCurrent = useCallback(() => status === "ready" && mfaFlow.epoch() === epoch, [status, epoch]);
  const value = useMemo<StudioState>(
    () => ({
      status,
      sessionCurrent,
      me,
      blocked,
      loadError,
      expired,
      recovery,
      signIn,
      verifyMfa: mfaFlow.verify,
      recoverWithCode: mfaFlow.recover,
      cancelMfa,
      signOut,
      reload,
      recheckPlan: checkAccess,
    }),
    [status, sessionCurrent, me, blocked, loadError, expired, recovery, signIn, cancelMfa, signOut, reload, checkAccess],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
