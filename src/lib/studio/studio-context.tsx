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
import { syncPushDevice, unregisterPushDevice } from "@/lib/studio/push";
import { getSupabase, isStudioConfigured } from "@/lib/studio/supabase";

/**
 * Sesión del fotógrafo. Vive en el layout raíz para que el arranque y los
 * avisos sepan si hay sesión; el modo cliente no la usa.
 */

export type StudioStatus = "loading" | "signedOut" | "ready" | "blocked" | "error";
export type BlockReason = "no_studio" | "email_unverified";

type StudioState = {
  status: StudioStatus;
  me: Me | null;
  blocked: BlockReason | null;
  /** Clave de texto del error que impidió cargar el perfil. */
  loadError: string | null;
  /** La sesión venció (refresh token inválido): el login lo explica. */
  expired: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
};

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
  const loading = useRef(false);

  const loadMe = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    setLoadError(null);
    try {
      const profile = await getMe();
      setMe(profile);
      setBlocked(null);
      setStatus("ready");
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
    });
  }, [expire]);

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

  const value = useMemo<StudioState>(
    () => ({ status, me, blocked, loadError, expired, signIn, signOut, reload }),
    [status, me, blocked, loadError, expired, signIn, signOut, reload],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
