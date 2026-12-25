// Sustituye las peticiones, la sesión y la navegación al montar GalleryProvider en Node.
import { registerHooks } from "node:module";
import { useEffect } from "react";
import type {
  fetchPhotoUrls as requestPhotoUrls,
  fetchPreview as requestPreview,
  toggleSelection as requestToggle,
} from "../../src/api/client.ts";
import "./download-grid-runtime.ts";

export const AppState = { addEventListener: () => ({ remove() {} }) };
export const router = { replace(_href: string) {} };
/** Lo que se le dijo al lector de pantalla. */
export const announcements: string[] = [];
export const Platform = { OS: "ios" };
export const AccessibilityInfo = {
  announceForAccessibility: (text: string) => void announcements.push(text),
};
export function useFocusEffect(effect: () => void | (() => void)) {
  useEffect(effect, [effect]);
}

type Stored = { galleryId: string; token: string };
const session: Stored = { galleryId: "test-gallery", token: "test-token" };
/** Manifiesto mínimo de una galería: sin tope y sin fotos. */
export const manifestOf = (stored: Stored, gallery: Record<string, unknown> = {}) => ({
  session: stored,
  manifest: {
    gallery: {
      id: stored.galleryId,
      selectionLimit: null,
      extraPhotoPriceCents: null,
      selectionSubmittedAt: null,
      ...gallery,
    },
    photos: [] as { id: string; code?: string }[],
    thumbs: [],
    selectedPhotoIds: [] as string[],
  },
});
/** Galería activa y su manifiesto: cada prueba los cambia con `mock.method`. */
export const galleries = {
  active: async (): Promise<Stored | null> => session,
  manifest: async (stored: Stored) => manifestOf(stored),
};
export const getActiveSession = () => galleries.active();
export const fetchManifest = (stored: Stored) => galleries.manifest(stored);
export const listSessions = async () => [];
export const removeSession = async () => {};
export const submitSelection = async () => ({});
export const selections: { toggle: typeof requestToggle } = {
  toggle: async () => { throw new Error("Cambio de favorita inesperado"); },
};
export const toggleSelection: typeof requestToggle = (...args) => selections.toggle(...args);
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export const thumbnails: { urls: typeof requestPhotoUrls; preview: typeof requestPreview } = {
  urls: async () => ({ urls: [], missing: [] }),
  preview: async () => { throw new Error("Petición de miniatura inesperada"); },
};
export const fetchPhotoUrls: typeof requestPhotoUrls = (...args) => thumbnails.urls(...args);
export const fetchPreview: typeof requestPreview = (...args) => thumbnails.preview(...args);

const adapters = new Set(["react-native", "expo-router", "@/api/client", "@/lib/session"]);
registerHooks({
  resolve(id, context, next) {
    if (adapters.has(id)) return { shortCircuit: true, url: import.meta.url };
    return next(id, context);
  },
});
