import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { useTranslation } from "react-i18next";

import { useGallery } from "@/lib/gallery-context";

const NOTICE_MS = 2600;
/** El aviso con «Reintentar» dura más: hay que alcanzar a tocarlo. */
const RETRY_NOTICE_MS = 6000;

const NONE: ReadonlyMap<string, boolean> = new Map();

/**
 * Corazón de una foto con su aviso (tope del paquete, selección ya enviada o
 * no se pudo guardar). Lo comparten la grilla, la búsqueda y el visor.
 */
export function useFavoriteToggle() {
  const { t } = useTranslation();
  const { manifest, toggle } = useGallery();
  const limit = manifest?.gallery.selectionLimit ?? 0;
  const photos = manifest?.photos;
  const [notice, setNotice] = useState<string | null>(null);
  // Fotos que no se pudieron guardar, con el valor que se quería: «Reintentar»
  // manda ese mismo valor, no lo contrario de lo que haya ahora en pantalla.
  const [failed, setFailed] = useState<ReadonlyMap<string, boolean>>(NONE);
  const failedRef = useRef(failed);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    failedRef.current = NONE;
    setFailed(NONE);
    setNotice(null);
  }, []);

  /** Uno solo nombra la foto; varios se reintentan juntos. */
  const failedText = useCallback(
    (ids: ReadonlyMap<string, boolean>) => {
      if (ids.size > 1) return t("gallery.saveFailedMany");
      const [id] = ids.keys();
      const code = photos?.find((photo) => photo.id === id)?.code;
      return code ? t("gallery.saveFailedPhoto", { code }) : t("gallery.saveFailed");
    },
    [photos, t],
  );

  const onToggle = useCallback(
    async (id: string, selected: boolean) => {
      // Un toque nuevo deja atrás el fallo anterior de esa foto: «Reintentar»
      // no debe mandar después un valor que el cliente ya cambió.
      if (failedRef.current.has(id)) {
        const rest = new Map(failedRef.current);
        rest.delete(id);
        if (rest.size === 0) clear();
        else {
          failedRef.current = rest;
          setFailed(rest);
        }
      }
      const result = await toggle(id, selected);
      // La pantalla se cerró mientras se guardaba: no hay a quién avisar.
      if (!mounted.current || result === "ok") return;
      let text: string;
      if (result === "error") {
        const next = new Map(failedRef.current).set(id, selected);
        failedRef.current = next;
        setFailed(next);
        text = failedText(next);
      } else {
        failedRef.current = NONE;
        setFailed(NONE);
        text =
          result === "limit_reached"
            ? t("gallery.limitReached", { count: limit, limit })
            : t("gallery.alreadySubmitted");
        setNotice(text);
      }
      // `role="alert"` no se lee solo en iOS: se anuncia a mano. En Android lo
      // lee la región viva del aviso; anunciarlo también lo repetiría.
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(clear, result === "error" ? RETRY_NOTICE_MS : NOTICE_MS);
    },
    [toggle, failedText, clear, t, limit],
  );

  const onRetry = useCallback(() => {
    const retries = failedRef.current;
    clear();
    for (const [id, selected] of retries) void onToggle(id, selected);
  }, [clear, onToggle]);

  return {
    notice: failed.size > 0 ? failedText(failed) : notice,
    /** Solo cuando el aviso es «no se pudo guardar». */
    onRetry: failed.size > 0 ? onRetry : null,
    onToggle,
  };
}
