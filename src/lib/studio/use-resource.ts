import { useCallback, useContext, useEffect, useRef, useState, type SetStateAction } from "react";
import { AppState } from "react-native";
import { useTranslation } from "react-i18next";

import { StudioApiError } from "@/api/studio";
import { errorMessageKey } from "@/lib/studio/errors";
import { StudioRecoveryActive } from "@/lib/studio/studio-route";
import { useStudio } from "@/lib/studio/studio-context";

type State<T> = { key: string | null; data: T | null; error: Error | null };

/**
 * Carga de una pantalla: datos, error y recarga. `key` identifica lo que se
 * pide (el id de la galería, el rango de fechas): al cambiar, se vuelve a
 * cargar. Sin caché global a propósito: el fotógrafo quiere el dato fresco
 * (¿ya eligió mi cliente?).
 *
 * Si quedó en error y el perfil del estudio vuelve a cargar (volvió la red),
 * se recarga sola: no hace falta un segundo «Reintentar».
 */
export function useResource<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<State<T>>({ key: null, data: null, error: null });
  const [refreshing, setRefreshing] = useState(false);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  const keyRef = useRef(key);

  useEffect(() => {
    loadRef.current = load;
    keyRef.current = key;
  });

  useEffect(() => {
    let active = true;
    loadRef
      .current()
      .then((data) => {
        if (active) setState({ key, data, error: null });
      })
      .catch((error: Error) => {
        if (!(error instanceof StudioApiError)) console.error(error);
        if (active) setState({ key, data: null, error });
      });
    return () => {
      active = false;
    };
  }, [key, nonce]);

  /** Vuelve a cargar mostrando el estado de carga. */
  const reload = useCallback(() => {
    setState((prev) => ({ ...prev, key: null }));
    setNonce((n) => n + 1);
  }, []);

  useRetryOnRecovery(state.key === key ? state.error : null, reload);

  /** Recarga sin vaciar la pantalla (tirar para refrescar, volver de editar). */
  const refresh = useCallback(async () => {
    const requested = keyRef.current;
    setRefreshing(true);
    try {
      const data = await loadRef.current();
      if (keyRef.current === requested) setState({ key: requested, data, error: null });
    } catch (error) {
      if (!(error instanceof StudioApiError)) console.error(error);
      if (keyRef.current === requested) setState((prev) => ({ ...prev, error: error as Error }));
    } finally {
      setRefreshing(false);
    }
  }, []);

  const setData = useCallback((action: SetStateAction<T | null>) => {
    setState((prev) => ({
      ...prev,
      data: typeof action === "function" ? (action as (prev: T | null) => T | null)(prev.data) : action,
    }));
  }, []);

  const loading = state.key !== key;
  return {
    data: loading ? null : state.data,
    setData,
    error: loading ? null : state.error,
    loading,
    refreshing,
    reload,
    refresh,
  };
}

/** Consumir cada recuperación una sola vez, aunque el reintento vuelva a fallar. */
export function useRetryOnRecovery(
  error: unknown,
  reload: () => void,
  moreError?: unknown,
  loadMore?: () => void,
) {
  const { recovery, sessionCurrent } = useStudio();
  const active = useContext(StudioRecoveryActive);
  const seen = useRef(recovery);
  useEffect(() => {
    if (seen.current === recovery || !active || AppState.currentState !== "active" || !sessionCurrent()) return;
    seen.current = recovery;
    const retry = (cause: unknown) => cause != null && (
      recovery?.source === "profile" || (cause instanceof StudioApiError && cause.code === "offline")
    );
    if (retry(error)) reload();
    else if (retry(moreError)) loadMore?.();
  }, [active, sessionCurrent, recovery, error, moreError, reload, loadMore]);
}

/** Texto de un error de la API (o genérico). */
export function useErrorText() {
  const { t } = useTranslation();
  return useCallback(
    (error: unknown) =>
      error instanceof StudioApiError
        ? t(errorMessageKey(error.code, error.reason))
        : t("errors.generic"),
    [t],
  );
}
