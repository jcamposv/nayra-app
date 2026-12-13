import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useGallery } from "@/lib/gallery-context";

const NOTICE_MS = 2600;

/**
 * Corazón de una miniatura con su aviso (tope del paquete o selección ya
 * enviada). Lo comparten la grilla y los resultados de búsqueda.
 */
export function useFavoriteToggle() {
  const { t } = useTranslation();
  const { manifest, toggle } = useGallery();
  const limit = manifest?.gallery.selectionLimit ?? 0;
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onToggle = useCallback(
    async (id: string) => {
      const result = await toggle(id);
      const message =
        result === "limit_reached"
          ? t("gallery.limitReached", { count: limit, limit })
          : result === "already_submitted"
            ? t("gallery.alreadySubmitted")
            : null;
      if (!message) return;
      setNotice(message);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setNotice(null), NOTICE_MS);
    },
    [toggle, t, limit],
  );

  return { notice, onToggle };
}
