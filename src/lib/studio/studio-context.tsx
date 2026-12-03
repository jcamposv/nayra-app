import { AppState } from "react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getMe, setStudioApiHandlers, StudioApiError, type Me } from "@/api/studio";
import { setMode } from "@/lib/mode";
import { appIncluded } from "@/lib/studio/plan";
import { syncPushDevice, unregisterPushDevice } from "@/lib/studio/push";
import { getSupabase, isStudioConfigured } from "@/lib/studio/supabase";

/**
 * Sesión del fotógrafo. Vive en el layout raíz para que el arranque y los
 * avisos sepan si hay sesión; el modo cliente no la usa.
 */

/** `plan`: hay sesión, pero el plan (Gratis) no incluye la app. */
export type StudioStatus = "loading" | "signedOut" | "ready" | "blocked" | "plan" | "error";
export type BlockReason = "no_studio" | "email_unverified";

type StudioState = {
  status: StudioStatus;
  me: Me | null;
  blocked: BlockReason | null;
  /** Clave de texto del error que impidió cargar el perfil. */
  loadError: string | null;
  /** La sesión venció (refresh token inválido): el login lo explica. */
  expired: boolean;
  /**
   * Sube cada vez que el perfil carga bien. Las pantallas que quedaron en
   * error (p. ej. sin red al abrir) lo miran para volver a cargar solas.
   */
  generation: number;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
};

/** Reintento del perfil sin red: 3 s, 6 s, 12 s… hasta 30 s. */
const RETRY_BASE_MS = 3_000;
const RETRY_MAX_MS = 30_000;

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
  const [generation, setGeneration] = useState(0);
  const loading = useRef(false);

  const loadMe = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const profile = await getMe();
      setMe(profile);
      setBlocked(null);
      setLoadError(null);
      // Sin la app en el plan, solo `/me` responde: ni push ni `generation`
      // (las pantallas recargan cuando el plan vuelve a incluir la app).
      if (!appIncluded(profile)) {
        setStatus("plan");
        void setMode("studio");
        return;
      }
      setStatus("ready");
      setGeneration((n) => n + 1);
      void setMode("studio");
      // Cada arranque refresca el teléfono en el servidor (idioma, versión,
      // last_seen). Si falla, la app sigue: solo se pierden avisos.
      syncPushDevice().catch((cause) => {
        console.warn("No se pudo registrar el teléfono para avisos", cause);
      });
    } catch (cause) {
      if (cause instanceof StudioApiError) {
        if (cause.code === "no_studio" || cause.code === "email_unverified") {
          setBlocked(cause.code);
          setStatus("blocked");
          return;
        }
        if (cause.code === "plan_required") {
          setStatus("plan");
          return;
        }
        // El 401 ya lo resolvió `onUnauthorized`.
        if (cause.code === "unauthorized") return;
        setLoadError(cause.code === "offline" ? "errors.offline" : "errors.generic");
      } else {
        console.error("No se pudo cargar el perfil del estudio", cause);
        setLoadError("errors.generic");
      }
      setStatus("error");
    } finally {
      loading.current = false;
    }
  }, []);

  // El token ya no se puede refrescar: sesión local fuera y al login.
  const expire = useCallback(() => {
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
    });
  }, [expire, loadMe]);

  useEffect(() => {
    if (!isStudioConfigured) return;
    const auth = getSupabase().auth;
    let active = true;
    auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (data.session) void loadMe();
        else setStatus("signedOut");
      })
      .catch((cause) => {
        console.warn("No se pudo leer la sesión del fotógrafo", cause);
        if (active) setStatus("signedOut");
      });
    const { data } = auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        setMe(null);
        setStatus("signedOut");
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [loadMe]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { error } = await getSupabase().auth.signInWithPassword({ email, password });
      if (error) throw error;
      setExpired(false);
      setStatus("loading");
      await loadMe();
    },
    [loadMe],
  );

  const signOut = useCallback(async () => {
    // Primero el token de push: después ya no hay sesión para borrarlo.
    await unregisterPushDevice();
    // `local`: cierra solo este teléfono, no la sesión de la web.
    const { error } = await getSupabase().auth.signOut({ scope: "local" });
    if (error) console.warn("No se pudo cerrar la sesión en el servidor", error);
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
  // volver a la app. Al cargar, `generation` avisa a las pestañas.
  useEffect(() => {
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
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      attempt = 0;
      void loadMe();
      schedule();
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [status, loadMe]);

  // Al volver a la app (quizá de mejorar el plan en la web), se mira de nuevo.
  useEffect(() => {
    if (status !== "plan") return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadMe();
    });
    return () => subscription.remove();
  }, [status, loadMe]);

  const value = useMemo<StudioState>(
    () => ({ status, me, blocked, loadError, expired, generation, signIn, signOut, reload }),
    [status, me, blocked, loadError, expired, generation, signIn, signOut, reload],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
