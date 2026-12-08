import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import {
  Album,
  Asset,
  getPermissionsAsync,
  requestPermissionsAsync,
} from "expo-media-library";

/**
 * «Guardar en el teléfono» (#207), la parte nativa. Solo se pide permiso
 * para AGREGAR a Fotos, nunca para leerlas:
 *
 * - iOS: acceso «solo agregar» (NSPhotoLibraryAddUsageDescription). Con ese
 *   acceso iOS no deja crear álbumes, así que las fotos van a la biblioteca
 *   sin álbum en vez de pedir acceso de lectura.
 * - Android 11+: MediaStore deja insertar los archivos propios sin ningún
 *   permiso, también en una carpeta propia: el álbum «<estudio> – <galería>».
 * - Android 10 y anteriores: WRITE_EXTERNAL_STORAGE, el único permiso de
 *   escritura que hay. READ_MEDIA_* sigue bloqueado en app.json.
 */
const NEEDS_PERMISSION =
  Platform.OS === "ios" ||
  (Platform.OS === "android" && Number(Platform.Version) < 30);

/** Solo Android puede poner las fotos en un álbum sin acceso de lectura. */
export const SUPPORTS_ALBUM = Platform.OS === "android";

export type SavePermission = "granted" | "denied";

export async function ensureSavePermission(): Promise<SavePermission> {
  if (!NEEDS_PERMISSION) return "granted";
  const current = await getPermissionsAsync(true);
  if (current.granted) return "granted";
  if (!current.canAskAgain) return "denied";
  const asked = await requestPermissionsAsync(true);
  return asked.granted ? "granted" : "denied";
}

const TEMP_DIR = new Directory(Paths.cache, "save-to-phone");

/**
 * Baja una foto a la caché de la app. `signal` corta la descarga en curso
 * (Cancelar); el archivo a medias no queda.
 */
export async function downloadToCache(
  url: string,
  fileName: string,
  signal: AbortSignal,
): Promise<File> {
  TEMP_DIR.create({ idempotent: true, intermediates: true });
  return File.downloadFileAsync(url, new File(TEMP_DIR, fileName), {
    idempotent: true,
    signal,
  });
}

/**
 * Guarda archivos locales en Fotos. En Android, el primero crea el álbum (o
 * reusa la carpeta si ya existe) y los demás van a él. Si el álbum no se
 * puede crear, las fotos se guardan igual, sin álbum: perder el lote por el
 * álbum sería peor. `album` dice dónde quedaron (null: sin álbum).
 */
export function createPhoneSaver(name: string | null) {
  let target: Album | null = null;
  let useAlbum = SUPPORTS_ALBUM && Boolean(name);
  return {
    get album(): string | null {
      return useAlbum ? name : null;
    },
    async save(file: File): Promise<void> {
      if (!useAlbum || !name) {
        await Asset.create(file.uri);
      } else if (target) {
        await Asset.create(file.uri, target);
      } else {
        try {
          target = await Album.create(name, [file.uri]);
        } catch (cause) {
          console.warn(`No se pudo crear el álbum «${name}»; se guarda sin álbum`, cause);
          useAlbum = false;
          await Asset.create(file.uri);
        }
      }
    },
  };
}

/** Borra la carpeta temporal entera: no deja originales en la caché. */
export function clearTempFiles(): void {
  if (TEMP_DIR.exists) TEMP_DIR.delete();
}
