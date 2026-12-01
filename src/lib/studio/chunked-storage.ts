/**
 * Almacenamiento para la sesión de Supabase sobre SecureStore. La sesión
 * (access y refresh token más el usuario) suele pasar de 2 KB, y SecureStore
 * no promete guardar valores tan grandes en Android. Se parte en trozos con
 * un contador aparte. Sin imports para probarlo con `node --test`.
 */

export type KeyValueBackend = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  deleteItem: (key: string) => Promise<void>;
};

export type AuthStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

/** Bajo los 2048 bytes que avisa SecureStore, contando UTF-8 de 3 bytes. */
export const CHUNK_SIZE = 600;

/** SecureStore solo admite `[A-Za-z0-9._-]` en las claves. */
export function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function createChunkedStorage(backend: KeyValueBackend): AuthStorage {
  const countKey = (key: string) => `${safeKey(key)}.n`;
  const chunkKey = (key: string, i: number) => `${safeKey(key)}.${i}`;

  async function readCount(key: string): Promise<number> {
    const raw = await backend.getItem(countKey(key));
    const count = raw ? Number(raw) : 0;
    return Number.isInteger(count) && count > 0 ? count : 0;
  }

  async function removeItem(key: string): Promise<void> {
    const count = await readCount(key);
    await backend.deleteItem(countKey(key));
    for (let i = 0; i < count; i++) await backend.deleteItem(chunkKey(key, i));
  }

  return {
    async getItem(key) {
      const count = await readCount(key);
      if (count === 0) return null;
      const chunks: string[] = [];
      for (let i = 0; i < count; i++) {
        const chunk = await backend.getItem(chunkKey(key, i));
        // Un trozo perdido invalida la sesión entera: mejor pedir login que
        // entregar un JSON a medias.
        if (chunk === null) return null;
        chunks.push(chunk);
      }
      return chunks.join("");
    },
    async setItem(key, value) {
      const previous = await readCount(key);
      const count = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
      for (let i = 0; i < count; i++) {
        await backend.setItem(
          chunkKey(key, i),
          value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
        );
      }
      await backend.setItem(countKey(key), String(count));
      for (let i = count; i < previous; i++) await backend.deleteItem(chunkKey(key, i));
    },
    removeItem,
  };
}
