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
export const router = { replace() {} };
export function useFocusEffect(effect: () => void | (() => void)) {
  useEffect(effect, [effect]);
}

const session = { galleryId: "test-gallery", token: "test-token" };
export const getActiveSession = async () => session;
export const fetchManifest = async () => ({ session, manifest: { thumbs: [], selectedPhotoIds: [] } });
export const listSessions = async () => [];
export const removeSession = async () => {};
export const submitSelection = async () => ({});
export const selections: { toggle: typeof requestToggle } = {
  toggle: async () => { throw new Error("Cambio de favorita inesperado"); },
};
export const toggleSelection: typeof requestToggle = (...args) => selections.toggle(...args);
export class ApiError extends Error {}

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
