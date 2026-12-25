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
import { AppState } from "react-native";
import { router, useFocusEffect } from "expo-router";

import {
  ApiError,
  fetchManifest,
  fetchPhotoUrls,
  fetchPreview,
  getActiveSession,
  submitSelection as submitSelectionApi,
  toggleSelection as toggleSelectionApi,
  type Manifest,
} from "@/api/client";
import {
  listSessions,
  removeSession,
  type StoredSession,
} from "@/lib/session";
import { queueThumbnailIds } from "@/lib/thumbnail-queue";

/**
 * Estado de la galería abierta. Concentra lo que la app hace distinto de la
 * web: las URLs de R2 firmadas caducan, y `expo-image` cachea por URL, así
 * que re-firmar a lo bruto volvería a descargar la galería entera.
 */

/** Se pide una URL nueva con este margen antes de que caduque. */
const RENEW_MARGIN_MS = 5 * 60 * 1000;

/** Se agrupan las peticiones de la ventana visible en un solo viaje. */
const BATCH_DELAY_MS = 250;

/** Tope del endpoint. */
const BATCH_MAX = 100;

/**
 * Cuántas derivadas se generan a la vez. Cada una baja el original y lo pasa
 * por sharp en el servidor, así que pedir cien de golpe al abrir una galería
 * recién subida la tumbaría.
 */
const GENERATE_CONCURRENCY = 3;

/** Reintento sin red: 3 s, 6 s, 12 s… hasta 30 s. */
const RETRY_BASE_MS = 3_000;
const RETRY_MAX_MS = 30_000;

type Entry = { url: string; expiresAt: number; code?: string };

export type ToggleResult = "ok" | "limit_reached" | "already_submitted" | "error";

type GalleryState = {
  session: StoredSession | null;
  manifest: Manifest | null;
  loading: boolean;
  error: string | null;
  selected: Set<string>;
  urls: Record<string, Entry>;
  /** Pide (o re-pide) las URLs de los ids que lo necesiten. */
  ensureUrls: (ids: string[]) => void;
  /** La imagen falló: se descarta la URL y se pide otra. */
  markStale: (id: string) => void;
  /** Deja la favorita en `selected` (el valor que se quiere, no «alternar»). */
  toggle: (photoId: string, selected: boolean) => Promise<ToggleResult>;
  submit: () => Promise<boolean>;
  leave: () => Promise<void>;
  /** Vuelve a pedir la galería tras un error (botón «Reintentar»). */
  retry: () => void;
  /** Otra pantalla recibió `session_invalid`: se quita la galería y se vuelve al inicio. */
  expireSession: () => void;
};

const GalleryContext = createContext<GalleryState | null>(null);

export function useGallery(): GalleryState {
  const value = useContext(GalleryContext);
  if (!value) throw new Error("useGallery fuera de GalleryProvider");
  return value;
}

export function GalleryProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StoredSession | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [urls, setUrls] = useState<Record<string, Entry>>({});

  const urlsRef = useRef(urls);
  useEffect(() => {
    urlsRef.current = urls;
  }, [urls]);
  const pending = useRef<Set<string>>(new Set());
  const inFlight = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenRef = useRef<string | null>(null);

  /**
   * La sesión murió: el fotógrafo regeneró el enlace, o caducó. Se quita
   * solo esta galería —las demás del dispositivo siguen sirviendo— y el
   * arranque decide a dónde ir.
   */
  const expire = useCallback(async (galleryId?: string) => {
    if (galleryId) await removeSession(galleryId);
    router.replace("/");
  }, []);

  const loadedId = useRef<string | null>(null);
  /**
   * Número de la carga más reciente. Una respuesta que llega tarde (de la
   * galería anterior, o de un reintento viejo) no toca nada: ni el
   * manifiesto, ni la sesión, ni `loading`, ni el error.
   */
  const loadSeq = useRef(0);
  /** Sube cada vez que el servidor fija las favoritas (carga o relectura). */
  const selectionEpoch = useRef(0);

  /**
   * Cambio de favorita en camino, por foto. `wanted` es el último valor que
   * pidió el cliente: si toca otra vez antes de la respuesta, se manda al
   * terminar el que está en vuelo (gana el último).
   */
  const flights = useRef<Map<string, { wanted: boolean; done: Promise<ToggleResult> }>>(
    new Map(),
  );

  /** `silent`: reintento de fondo; la pantalla de error sigue hasta que cargue. */
  const load = useCallback(async (silent = false) => {
    const seq = ++loadSeq.current;
    const stored = await getActiveSession();
    if (seq !== loadSeq.current) return;
    if (!stored) {
      router.replace("/access");
      return;
    }
    if (loadedId.current !== stored.galleryId) {
      // Los corazones en camino son de la galería anterior.
      flights.current.clear();
    }
    loadedId.current = stored.galleryId;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await fetchManifest(stored);
      if (seq !== loadSeq.current) return;
      setError(null);
      tokenRef.current = result.session.token;
      selectionEpoch.current += 1;
      setSession(result.session);
      setManifest(result.manifest);
      setSelected(new Set(result.manifest.selectedPhotoIds));
      setUrls(
        Object.fromEntries(
          result.manifest.thumbs.map((t) => [
            t.id,
            { url: t.url, expiresAt: Date.parse(t.expiresAt), code: t.code },
          ]),
        ),
      );
    } catch (cause) {
      if (seq !== loadSeq.current) return;
      if (cause instanceof ApiError && cause.code === "session_invalid") {
        void expire(stored.galleryId);
        return;
      }
      setError(
        cause instanceof ApiError && cause.code === "offline"
          ? "errors.offline"
          : "errors.generic",
      );
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [expire]);

  /**
   * Recarga cuando cambia la galería activa. Al volver de "Tus galerías" la
   * pantalla puede seguir montada, y sin esto enseñaría las fotos de la
   * galería anterior con el nombre de la nueva.
   */
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const stored = await getActiveSession();
        if (!active) return;
        if (loadedId.current !== (stored?.galleryId ?? null)) void load();
      })();
      return () => {
        active = false;
      };
    }, [load]),
  );

  // Sin red al abrir: se reintenta solo, cada vez más espaciado, y al volver
  // a la app. Así, cuando vuelve la conexión, la galería aparece sin
  // cerrar la app.
  useEffect(() => {
    if (!error) return;
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void load(true).then(() => {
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
      void load(true);
      schedule();
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [error, load]);

  const retry = useCallback(() => void load(), [load]);
  const expireSession = useCallback(
    () => void expire(loadedId.current ?? undefined),
    [expire],
  );


  const flush = useCallback(async function flush() {
    const token = tokenRef.current;
    const active = inFlight.current;
    const queued = [...pending.current].filter((id) => !active.has(id));
    const ids = queued.slice(-BATCH_MAX).reverse();
    for (const id of queued) pending.current.delete(id);
    if (!token || ids.length === 0) return;
    for (const id of ids) active.add(id);
    const merge = (
      entries: { id: string; url: string; expiresAt: string; code?: string }[],
    ) => {
      if (entries.length === 0) return;
      setUrls((prev) => {
        const next = { ...prev };
        for (const entry of entries) {
          next[entry.id] = {
            url: entry.url,
            expiresAt: Date.parse(entry.expiresAt),
            // La ruta de una sola foto no trae código: se conserva el que ya
            // había en vez de borrarlo.
            code: entry.code ?? prev[entry.id]?.code,
          };
        }
        return next;
      });
    };

    try {
      const { urls: fresh, missing } = await fetchPhotoUrls(token, ids);
      merge(fresh);

      // `missing` son las fotos a las que todavía no se les ha pasado sharp.
      // La ruta de una sola foto las genera al vuelo y desde entonces caen
      // en el camino rápido del lote.
      const missingIds = new Set(missing);
      const toGenerate = ids.filter((id) => missingIds.has(id));
      for (let i = 0; i < toGenerate.length; i += GENERATE_CONCURRENCY) {
        const slice = toGenerate.slice(i, i + GENERATE_CONCURRENCY);
        const generated = await Promise.all(
          slice.map((id) =>
            fetchPreview(token, id, "thumb")
              .then((result) => ({
                id,
                url: result.url,
                expiresAt: result.expiresAt,
              }))
              .catch(() => null),
          ),
        );
        merge(generated.filter((entry) => entry !== null));
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "session_invalid") {
        void expire();
      }
      // Cualquier otro fallo se reintenta solo en el próximo scroll.
    } finally {
      for (const id of ids) active.delete(id);
      // Un fallo de imagen puede pedir otra URL mientras se termina el lote.
      if (timer.current === null && ids.some((id) => pending.current.has(id))) void flush();
    }
  }, [expire]);

  const scheduleFlush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void flush();
    }, BATCH_DELAY_MS);
  }, [flush]);

  const ensureUrls = useCallback(
    (ids: string[]) => {
      const deadline = Date.now() + RENEW_MARGIN_MS;
      const needed = ids.filter((id) =>
        !inFlight.current.has(id) && !(urlsRef.current[id]?.expiresAt > deadline),
      );
      if (needed.length === 0) return;
      queueThumbnailIds(pending.current, needed, BATCH_MAX);
      scheduleFlush();
    },
    [scheduleFlush],
  );

  const markStale = useCallback(
    (id: string) => {
      setUrls((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      queueThumbnailIds(pending.current, [id], BATCH_MAX);
      scheduleFlush();
    },
    [scheduleFlush],
  );

  useEffect(
    () => {
      const queued = pending.current;
      return () => {
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        queued.clear();
      };
    },
    [],
  );

  /**
   * Relee el manifiesto sin pasar por el estado de carga: la pantalla sigue
   * visible y solo cambia lo que el servidor diga (p. ej. que la selección ya
   * se envió desde otro dispositivo).
   */
  const refresh = useCallback(async () => {
    // No abre una carga nueva: solo se descarta si entretanto hubo una.
    const seq = loadSeq.current;
    const stored = await getActiveSession();
    if (!stored || seq !== loadSeq.current) return;
    try {
      const result = await fetchManifest(stored);
      if (seq !== loadSeq.current) return;
      tokenRef.current = result.session.token;
      selectionEpoch.current += 1;
      setSession(result.session);
      setManifest(result.manifest);
      setSelected(new Set(result.manifest.selectedPhotoIds));
    } catch (cause) {
      if (seq !== loadSeq.current) return;
      if (cause instanceof ApiError && cause.code === "session_invalid") {
        void expire(stored.galleryId);
        return;
      }
      // Sin red el sello llega en la próxima carga; el aviso ya se mostró.
      console.warn("No se pudo refrescar el manifiesto", cause);
    }
  }, [expire]);

  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const limit = manifest?.gallery.selectionLimit ?? null;
  // Tope duro: sin precio por foto adicional no se puede pasar del paquete.
  const hardLimit =
    limit !== null && manifest?.gallery.extraPhotoPriceCents === null ? limit : null;

  /**
   * El corazón cambia al instante y se confirma con el servidor. Se manda el
   * valor que se quiere, no «alternar». Si falla, vuelve a lo último que
   * confirmó el servidor y quien llama avisa (ver `useFavoriteToggle`).
   */
  const toggle = useCallback<GalleryState["toggle"]>(
    (photoId, desired) => {
      const token = tokenRef.current;
      if (!token) return Promise.resolve("error");
      const mark = (on: boolean) =>
        setSelected((prev) => {
          if (prev.has(photoId) === on) return prev;
          const next = new Set(prev);
          if (on) next.add(photoId);
          else next.delete(photoId);
          return next;
        });

      // En el tope no se marca para desmarcar enseguida: se avisa sin más.
      // También con otra petición de esa foto en camino.
      if (
        desired &&
        !selectedRef.current.has(photoId) &&
        hardLimit !== null &&
        selectedRef.current.size >= hardLimit
      ) {
        return Promise.resolve("limit_reached");
      }

      const flying = flights.current.get(photoId);
      if (flying) {
        flying.wanted = desired;
        mark(desired);
        return flying.done;
      }

      let confirmed = selectedRef.current.has(photoId);

      const gallery = loadedId.current;
      const epoch = selectionEpoch.current;
      const flight = { wanted: desired, done: Promise.resolve<ToggleResult>("ok") };
      const run = async (): Promise<ToggleResult> => {
        try {
          for (;;) {
            const sending = flight.wanted;
            try {
              const result = await toggleSelectionApi(token, photoId, sending);
              // Otra galería: esta respuesta ya no es de lo que se ve.
              if (loadedId.current !== gallery) return "ok";
              confirmed = result.selected;
              if (flight.wanted !== sending) continue;
              mark(confirmed);
              return "ok";
            } catch (cause) {
              if (loadedId.current !== gallery) return "ok";
              // Hay un toque más nuevo: se intenta con ese valor.
              if (flight.wanted !== sending) continue;
              // Si el manifiesto se releyó entretanto, manda lo que trajo.
              if (selectionEpoch.current === epoch) mark(confirmed);
              if (cause instanceof ApiError) {
                if (cause.code === "session_invalid") {
                  void expire();
                  return "error";
                }
                if (cause.code === "limit_reached") return "limit_reached";
                // Se envió desde otro dispositivo: se trae el estado sellado
                // para que la pantalla deje de ofrecer corazones.
                if (cause.code === "already_submitted") {
                  void refresh();
                  return "already_submitted";
                }
              }
              return "error";
            }
          }
        } finally {
          if (flights.current.get(photoId) === flight) flights.current.delete(photoId);
        }
      };
      flights.current.set(photoId, flight);
      mark(desired);
      flight.done = run();
      return flight.done;
    },
    [expire, refresh, hardLimit],
  );

  const submit = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return false;
    try {
      const result = await submitSelectionApi(token);
      setManifest((prev) =>
        prev
          ? {
              ...prev,
              gallery: {
                ...prev.gallery,
                selectionSubmittedAt: result.submittedAt,
              },
            }
          : prev,
      );
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "session_invalid") {
        void expire();
      }
      return false;
    }
  }, [expire]);

  /** Salir de esta galería: se quita del dispositivo y se vuelve al inicio. */
  const leave = useCallback(async () => {
    const current = await getActiveSession();
    if (current) await removeSession(current.galleryId);
    const rest = await listSessions();
    router.replace(rest.length > 0 ? "/galleries" : "/access");
  }, []);

  const value = useMemo<GalleryState>(
    () => ({
      session,
      manifest,
      loading,
      error,
      selected,
      urls,
      ensureUrls,
      markStale,
      toggle,
      submit,
      leave,
      retry,
      expireSession,
    }),
    [
      session,
      manifest,
      loading,
      error,
      selected,
      urls,
      ensureUrls,
      markStale,
      toggle,
      submit,
      leave,
      retry,
      expireSession,
    ],
  );

  return (
    <GalleryContext.Provider value={value}>{children}</GalleryContext.Provider>
  );
}
