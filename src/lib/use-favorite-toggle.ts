import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useGallery } from "@/lib/gallery-context";

const NOTICE_MS = 2600;
/** El aviso con «Reintentar» dura más: hay que alcanzar a tocarlo. */
const RETRY_NOTICE_MS = 6000;

type Notice = { text: string; retryId?: string };

/**
 * Corazón de una foto con su aviso (tope del paquete, selección ya enviada o
 * no se pudo guardar). Lo comparten la grilla, la búsqueda y el visor.
 */
export function useFavoriteToggle() {
  const { t } = useTranslation();
  const { manifest, toggle } = useGallery();
  const limit = manifest?.gallery.selectionLimit ?? 0;
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onToggle = useCallback(
    async (id: string) => {
      const result = await toggle(id);
      const next: Notice | null =
        result === "limit_reached"
          ? { text: t("gallery.limitReached", { count: limit, limit }) }
          : result === "already_submitted"
            ? { text: t("gallery.alreadySubmitted") }
            : result === "error"
              ? { text: t("gallery.saveFailed"), retryId: id }
              : null;
      if (!next) return;
      setNotice(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(
        () => setNotice(null),
        next.retryId ? RETRY_NOTICE_MS : NOTICE_MS,
      );
    },
    [toggle, t, limit],
  );

  const retryId = notice?.retryId;
  const onRetry = useCallback(() => {
    if (!retryId) return;
    clearTimeout(timer.current);
    setNotice(null);
    void onToggle(retryId);
  }, [retryId, onToggle]);

  return {
    notice: notice?.text ?? null,
    /** Solo cuando el aviso es «no se pudo guardar». */
    onRetry: retryId ? onRetry : null,
    onToggle,
  };
}
