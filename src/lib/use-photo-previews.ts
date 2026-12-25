import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, fetchPreview } from "@/api/client";

/** Sin entrada todavía: la vista previa se está pidiendo. */
export type PreviewState =
  | { status: "ready"; url: string; expiresAt: number }
  | { status: "error" };

const FAILED: PreviewState = { status: "error" };

/** Se pide otra firma con este margen antes de que caduque. */
const RENEW_MARGIN_MS = 5 * 60 * 1000;

/**
 * Cuántas fotos se recuerdan. Recorrer una galería de miles no acumula una
 * entrada por foto: las más viejas se sueltan y se vuelven a pedir si hace
 * falta.
 */
const KEEP = 11;

/**
 * Añade la entrada como la más reciente y suelta las más viejas. Las de la
 * ventana actual (`wantedKey`) no se sueltan nunca, lleguen cuando lleguen:
 * nadie las volvería a pedir mientras no se cambie de foto.
 */
function remember(
  prev: Record<string, PreviewState>,
  id: string,
  state: PreviewState,
  wantedKey: string,
): Record<string, PreviewState> {
  const wanted = new Set(wantedKey.split(","));
  const others = Object.keys(prev).filter((key) => key !== id && !wanted.has(key));
  const room = Math.max(0, KEEP - 1 - (wanted.size - (wanted.has(id) ? 1 : 0)));
  const kept = new Set(others.slice(Math.max(0, others.length - room)));
  const next: Record<string, PreviewState> = {};
  for (const key of Object.keys(prev)) {
    if (key !== id && (wanted.has(key) || kept.has(key))) next[key] = prev[key];
  }
  next[id] = state;
  return next;
}

/**
 * Vistas previas del visor, con el estado de cada foto por separado. Una
 * respuesta nunca se descarta por haber pasado a otra foto: al volver, la
 * foto ya está lista (o muestra «Reintentar» si falló).
 *
 * `wantedKey` son los ids de la foto visible y sus vecinas, unidos por comas
 * (una clave primitiva: el efecto no depende de la identidad de un arreglo).
 * El volumen es bajo y no hace falta lote. Solo se guarda la URL firmada; los
 * bytes los maneja `expo-image` en memoria.
 */
export function usePhotoPreviews(
  token: string | undefined,
  wantedKey: string,
  /** La sesión murió: reintentar no sirve, hay que salir de la galería. */
  onSessionInvalid: () => void,
) {
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({});
  const previewsRef = useRef(previews);
  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);
  const wantedRef = useRef(wantedKey);
  useEffect(() => {
    wantedRef.current = wantedKey;
  }, [wantedKey]);
  // Ids con la petición en curso: no se piden dos veces mientras llega.
  const inFlight = useRef<Set<string>>(new Set());
  // Ids cuya imagen ya se volvió a pedir sola tras fallar al abrir.
  const renewed = useRef<Set<string>>(new Set());

  /** `keep`: la foto sigue viéndose con la URL actual mientras llega otra. */
  const request = useCallback(
    (id: string, keep = false) => {
      if (!token || inFlight.current.has(id)) return;
      inFlight.current.add(id);
      if (!keep) {
        // Vuelve a «cargando» mientras llega.
        setPreviews((prev) => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      fetchPreview(token, id)
        .then(
          (result): PreviewState => ({
            status: "ready",
            url: result.url,
            expiresAt: Date.parse(result.expiresAt),
          }),
          (cause): PreviewState => {
            if (cause instanceof ApiError && cause.code === "session_invalid") {
              onSessionInvalid();
            }
            return FAILED;
          },
        )
        .then((state) => {
          inFlight.current.delete(id);
          setPreviews((prev) => remember(prev, id, state, wantedRef.current));
        });
    },
    [token, onSessionInvalid],
  );

  useEffect(() => {
    if (!wantedKey) return;
    const deadline = Date.now() + RENEW_MARGIN_MS;
    for (const id of wantedKey.split(",")) {
      const preview = previewsRef.current[id];
      // Las que fallaron se reintentan solas al volver a pasar por ellas.
      if (preview?.status !== "ready") request(id);
      // La firma está por caducar: se renueva sin quitar la foto.
      else if (!(preview.expiresAt > deadline)) request(id, true);
    }
  }, [wantedKey, request]);

  /** «Reintentar» de la tarjeta de error. */
  const retry = useCallback(
    (id: string) => {
      renewed.current.delete(id);
      request(id);
    },
    [request],
  );

  /**
   * La imagen no abrió (p. ej. la firma caducó con la app en segundo plano).
   * Se pide otra una vez antes de enseñar el error.
   */
  const fail = useCallback(
    (id: string) => {
      if (!renewed.current.has(id)) {
        renewed.current.add(id);
        request(id);
        return;
      }
      setPreviews((prev) => remember(prev, id, FAILED, wantedRef.current));
    },
    [request],
  );

  /** La imagen abrió bien: si su firma vuelve a caducar, se renueva sola otra vez. */
  const loaded = useCallback((id: string) => {
    renewed.current.delete(id);
  }, []);

  return { previews, retry, fail, loaded };
}
