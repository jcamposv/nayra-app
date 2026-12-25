import { useCallback, useEffect, useRef, useState } from "react";

import { fetchPreview } from "@/api/client";

/** Sin entrada todavía: la vista previa se está pidiendo. */
export type PreviewState =
  | { status: "ready"; url: string }
  | { status: "error" };

const FAILED: PreviewState = { status: "error" };

/**
 * Vistas previas del visor, con el estado de cada foto por separado. Una
 * respuesta nunca se descarta por haber pasado a otra foto: al volver, la
 * foto ya está lista (o muestra «Reintentar» si falló).
 *
 * `wanted` son la foto visible y sus vecinas, así que el volumen es bajo y no
 * hace falta lote. Solo se guarda la URL firmada; los bytes los maneja
 * `expo-image` en memoria.
 */
export function usePhotoPreviews(token: string | undefined, wanted: string[]) {
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({});
  const previewsRef = useRef(previews);
  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);
  // Ids con la petición en curso: no se piden dos veces mientras llega.
  const inFlight = useRef<Set<string>>(new Set());

  const request = useCallback(
    (id: string) => {
      if (!token || inFlight.current.has(id)) return;
      inFlight.current.add(id);
      // De «falló» vuelve a «cargando» mientras llega el reintento.
      setPreviews((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      fetchPreview(token, id)
        .then(
          (result): PreviewState => ({ status: "ready", url: result.url }),
          () => FAILED,
        )
        .then((state) => {
          inFlight.current.delete(id);
          setPreviews((prev) => ({ ...prev, [id]: state }));
        });
    },
    [token],
  );

  // Clave primitiva: el efecto no depende de la identidad del arreglo.
  const wantedKey = wanted.join(",");
  useEffect(() => {
    if (!wantedKey) return;
    for (const id of wantedKey.split(",")) {
      // Las que fallaron se reintentan solas al volver a pasar por ellas.
      if (previewsRef.current[id]?.status !== "ready") request(id);
    }
  }, [wantedKey, request]);

  /** La imagen no cargó (p. ej. la URL firmada caducó). */
  const fail = useCallback((id: string) => {
    setPreviews((prev) => ({ ...prev, [id]: FAILED }));
  }, []);

  return { previews, retry: request, fail };
}
