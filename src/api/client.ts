import {
  getActiveSession,
  getDeviceId,
  saveSession,
  updateSession,
  type StoredSession,
} from "@/lib/session";
import { nextCover, sameCover } from "@/lib/cover";
import type { Section } from "@/lib/gallery-sections";
import { getStudioAccessToken } from "@/lib/studio/supabase";
import { withinTimeout } from "@/lib/with-timeout";

/**
 * Cliente de `/api/client/v1`. El modo cliente nunca habla con Supabase ni con
 * R2 salvo para bajar los bytes de una URL que el servidor ya firmó: no lleva
 * llave anónima ni credenciales de almacenamiento. La única excepción es
 * opt-in: con sesión de fotógrafo en el teléfono, algunas rutas mandan su
 * access token en `X-Nayra-Studio-Access-Token` (solo a este backend) para que
 * el servidor no cuente al dueño como cliente.
 */

const BASE = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");

/**
 * Tope para leer el token del fotógrafo: es opcional (solo evita contar al
 * dueño) y `getSession()` puede refrescar el token con la red mala, así que
 * nunca debe frenar el manifiesto ni un corazón. Pasado el tope se manda sin
 * esa cabecera y el servidor trata la visita como un cliente más.
 */
const STUDIO_TOKEN_TIMEOUT_MS = 1_000;

/** Tope del reporte de descarga suelta: va en segundo plano, pero un fetch
 * colgado no debe dejar sockets abiertos compitiendo con los originales. */
const PHOTO_DOWNLOAD_TIMEOUT_MS = 10_000;

/** Tope de una búsqueda: con la red colgada el spinner no queda para siempre
 * (el corte llega como `offline`, que se puede reintentar). */
const SEARCH_TIMEOUT_MS = 15_000;

/** Códigos estables del backend; la app pone los textos. */
export type ApiErrorCode =
  | "invalid_request"
  | "invalid_code"
  | "gallery_unavailable"
  | "session_invalid"
  | "not_found"
  | "already_submitted"
  | "limit_reached"
  | "submit_empty"
  | "code_expired"
  | "code_exhausted"
  | "code_revoked"
  | "needs_selection"
  | "no_photos"
  | "too_large"
  | "too_many_attempts"
  | "server_error"
  | "offline";

export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
    this.name = "ApiError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST";
  body?: unknown;
  /** Token de sesión; sin él la petición va anónima (solo `/session`). */
  token?: string;
  headers?: Record<string, string>;
  /**
   * Adjuntar el access token del fotógrafo (si hay sesión) en
   * `X-Nayra-Studio-Access-Token`. Solo en las rutas que registran actividad
   * del cliente (manifiesto, favoritas, envío y reporte de descarga): el
   * servidor omite la métrica si esa cuenta es dueña de la galería.
   */
  studioToken?: boolean;
  /** Señal del llamante; su abort se propaga a la petición. */
  signal?: AbortSignal;
  /** Corta la petición a los `ms` dados (AbortController interno). */
  timeoutMs?: number;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = "GET",
    body,
    token,
    headers = {},
    studioToken = false,
    signal,
    timeoutMs,
  } = options;

  let response: Response;
  // Solo hay controller cuando alguien puede cortar: la señal del llamante o
  // el tope. Sin ninguno, la petición sale como siempre.
  const controller = signal || timeoutMs ? new AbortController() : null;
  const abortFromCaller = () => controller?.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const [deviceId, studioAccessToken] = await Promise.all([
      getDeviceId(),
      studioToken
        ? withinTimeout(getStudioAccessToken(), STUDIO_TOKEN_TIMEOUT_MS, null)
        : null,
    ]);
    if (controller && timeoutMs) {
      timer = setTimeout(() => controller.abort(), timeoutMs);
    }
    signal?.addEventListener("abort", abortFromCaller, { once: true });
    if (signal?.aborted) controller?.abort();
    try {
      response = await fetch(`${BASE}/api/client/v1${path}`, {
        method,
        headers: {
          "X-Nayra-Device": deviceId,
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
          ...(studioAccessToken
            ? { "X-Nayra-Studio-Access-Token": studioAccessToken }
            : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller?.signal,
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  } catch {
    throw new ApiError("offline");
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: ApiErrorCode }
      | null;
    throw new ApiError(payload?.error ?? "server_error");
  }
  return (await response.json()) as T;
}

export type SessionResponse = {
  session: { token: string; expiresAt: string };
  gallery: { id: string; title: string; studioName: string };
};

export async function openGallery(code: string): Promise<StoredSession> {
  const data = await request<SessionResponse>("/session", {
    method: "POST",
    body: { code },
  });
  const session: StoredSession = {
    token: data.session.token,
    expiresAt: data.session.expiresAt,
    galleryId: data.gallery.id,
    galleryTitle: data.gallery.title,
    studioName: data.gallery.studioName,
    openedAt: new Date().toISOString(),
  };
  await saveSession(session);
  return session;
}

export type PhotoMeta = {
  id: string;
  w: number | null;
  h: number | null;
  position: number;
  /**
   * Código corto para nombrar la foto ("014") al hablar con el fotógrafo.
   * Ya viene formateado; opcional mientras haya backends que no lo envían.
   */
  code?: string;
  /** Aditivo (nayra#216): id de `Manifest.sections`, o null sin sección. */
  sectionId?: string | null;
};

export type SignedUrl = {
  id: string;
  url: string;
  expiresAt: string;
  /** Mismo código que `PhotoMeta.code`; opcional por la misma razón. */
  code?: string;
};

export type Manifest = {
  gallery: {
    id: string;
    title: string;
    status: string;
    selectionLimit: number | null;
    extraPhotoPriceCents: number | null;
    currency: string;
    expiresAt: string | null;
    selectionSubmittedAt: string | null;
    hasCover: boolean;
    /** Aditivo: `false` = solo entrega, sin corazón ni envío. */
    favoritesEnabled?: boolean;
    /** Aditivo: miniatura de portada (~640px, con las marcas del cliente). */
    coverThumb?: SignedUrl | null;
    /** Aditivo (nayra#216): `true` = hay buscador (`GET /search`). */
    searchEnabled?: boolean;
  };
  studio: { name: string; logoUrl: string | null; branded: boolean };
  photos: PhotoMeta[];
  selectedPhotoIds: string[];
  thumbs: SignedUrl[];
  session?: { token: string; expiresAt: string };
  /** Aditivo (nayra#216): momentos publicados, en el orden del fotógrafo. */
  sections?: Section[];
};

/**
 * El manifiesto puede traer una sesión renovada (renovación deslizante); se
 * guarda al vuelo para que el cliente activo nunca vuelva a teclear su código.
 * También se guarda la portada, para pintarla en la lista de galerías. Solo
 * se escribe si algo cambió: la firma de la portada es estable por ventanas
 * de 30 min, así que no se reescribe el almacenamiento en cada arranque.
 */
export async function fetchManifest(session: StoredSession): Promise<{
  manifest: Manifest;
  session: StoredSession;
}> {
  const manifest = await request<Manifest>("/gallery", {
    token: session.token,
    studioToken: true,
  });
  const cover = nextCover(session.cover, manifest.gallery.coverThumb);
  if (!manifest.session && sameCover(session.cover, cover)) return { manifest, session };
  const next: StoredSession = {
    ...session,
    ...(manifest.session
      ? { token: manifest.session.token, expiresAt: manifest.session.expiresAt }
      : {}),
    cover,
  };
  await updateSession(next);
  return { manifest, session: next };
}

export function fetchPhotoUrls(
  token: string,
  ids: string[],
): Promise<{ urls: SignedUrl[]; missing: string[] }> {
  return request("/photo-urls", { method: "POST", body: { ids }, token });
}

/** Android no pone tope al `fetch`: sin esto un corazón puede quedar colgado. */
const TOGGLE_TIMEOUT_MS = 15_000;

/**
 * Deja la favorita en `selected`. Se manda el valor y no «alternar»: si la
 * respuesta se pierde, repetir la petición no deshace lo ya guardado. Un
 * servidor anterior ignora el campo y alterna; por eso manda la respuesta.
 */
export function toggleSelection(
  token: string,
  photoId: string,
  selected: boolean,
): Promise<{ selected: boolean; count: number }> {
  return request("/selections/toggle", {
    method: "POST",
    body: { photoId, selected },
    token,
    studioToken: true,
    timeoutMs: TOGGLE_TIMEOUT_MS,
  });
}

export function submitSelection(
  token: string,
): Promise<{ submittedAt: string; alreadySubmitted: boolean }> {
  return request("/selections/submit", { method: "POST", body: {}, token, studioToken: true });
}

/**
 * `code` es el código de la foto en la galería (aditivo en la API). `photoId`
 * también es aditivo (nayra#319): con él se reporta la descarga suelta; un
 * backend anterior no lo manda y entonces no hay reporte.
 */
export type DownloadItem = { name: string; url: string; code?: string; photoId?: string };
export type Downloads = {
  grant?: string;
  items: DownloadItem[];
  expiresAt?: string;
  zipUrl: string | null;
};

export function redeemDownloadCode(
  token: string,
  code: string,
): Promise<Downloads> {
  return request("/downloads/redeem", {
    method: "POST",
    body: { code },
    token,
  });
}

/**
 * Reporta UNA foto suelta ya descargada (guardada en el teléfono o abierta con
 * `Linking.openURL`): el original bajó directo de R2 y el backend no lo vio.
 * Una petición por foto, con el grant del canje; el ZIP no se reporta (ya lo
 * cuenta el backend) y este reporte no consume otro uso del código. Quien
 * llama lo dispara sin esperarlo (`reportPhotoDownloadInBackground` en
 * `@/lib/photo-download-report`): sin reintentos ni errores a la vista.
 */
export function reportPhotoDownload(
  token: string,
  grant: string,
  photoId: string,
): Promise<{ ok: true }> {
  return request("/downloads/photo", {
    method: "POST",
    body: { photoId },
    token,
    headers: { "X-Nayra-Grant": grant },
    studioToken: true,
    timeoutMs: PHOTO_DOWNLOAD_TIMEOUT_MS,
  });
}

/** Re-firma las descargas de un código ya canjeado sin gastar un uso. */
export function refreshDownloads(
  token: string,
  grant: string,
): Promise<Downloads> {
  return request("/downloads", { token, headers: { "X-Nayra-Grant": grant } });
}

export type PreviewResponse = {
  url: string;
  expiresAt: string;
  width: number | null;
  height: number | null;
};

/**
 * Preview de 1600px de una foto. Devuelve una URL firmada, no un redirect:
 * mandar el bearer a una URL prefirmada de R2 la rompería. La caché no sufre
 * porque las imágenes se guardan con `cacheKey` (el id de la foto), así que
 * una firma nueva no es una entrada nueva.
 *
 * Es además el camino que genera los derivados al vuelo, así que aquí van las
 * fotos que `/photo-urls` devuelve como `missing`.
 */
export function fetchPreview(
  token: string,
  photoId: string,
  size?: "thumb",
): Promise<PreviewResponse> {
  const query = size ? `?size=${size}` : "";
  return request(`/photos/${photoId}/preview${query}`, { token });
}

export type SearchResponse = {
  query: { matched: string[]; ignored: string[] };
  /** Ids del manifiesto, sin orden garantizado. */
  photoIds: string[];
};

/** Búsqueda por palabras (nayra#216). Solo con `gallery.searchEnabled`. */
export function searchPhotos(
  token: string,
  q: string,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  return request(`/search?q=${encodeURIComponent(q)}`, {
    token,
    signal,
    timeoutMs: SEARCH_TIMEOUT_MS,
  });
}

export function fetchCover(
  token: string,
): Promise<{ url: string; expiresAt: string }> {
  return request("/gallery/cover", { token });
}

export { getActiveSession };
