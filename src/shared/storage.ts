import {
  DEFAULT_SYNC_ENABLED,
  SYNC_ENABLED_STORAGE_KEY
} from "./constants";
import type { ExtensionSettings } from "./types";

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function getDefaultExtensionSettings(): ExtensionSettings {
  return { syncEnabled: DEFAULT_SYNC_ENABLED };
}

export function getStorageArea(
  storageArea?: StorageAreaLike
): StorageAreaLike {
  if (storageArea) {
    return storageArea;
  }

  const chromeStorage = globalThis.chrome?.storage?.local as
    | StorageAreaLike
    | undefined;

  if (!chromeStorage) {
    throw new Error("Chrome storage is not available.");
  }

  return chromeStorage;
}

export async function readExtensionSettings(
  storageArea?: StorageAreaLike
): Promise<ExtensionSettings> {
  try {
    const resolvedStorageArea = getStorageArea(storageArea);
    const storedValues = await resolvedStorageArea.get(SYNC_ENABLED_STORAGE_KEY);
    const storedSyncEnabled = storedValues[SYNC_ENABLED_STORAGE_KEY];

    return {
      syncEnabled:
        typeof storedSyncEnabled === "boolean"
          ? storedSyncEnabled
          : DEFAULT_SYNC_ENABLED
    };
  } catch {
    return getDefaultExtensionSettings();
  }
}

export async function writeExtensionSettings(
  settings: ExtensionSettings,
  storageArea?: StorageAreaLike
): Promise<ExtensionSettings> {
  const resolvedStorageArea = getStorageArea(storageArea);

  await resolvedStorageArea.set({
    [SYNC_ENABLED_STORAGE_KEY]: settings.syncEnabled
  });

  return settings;
}

export async function readSyncEnabled(
  storageArea?: StorageAreaLike
): Promise<boolean> {
  const settings = await readExtensionSettings(storageArea);
  return settings.syncEnabled;
}

export async function writeSyncEnabled(
  syncEnabled: boolean,
  storageArea?: StorageAreaLike
): Promise<boolean> {
  const settings = await writeExtensionSettings({ syncEnabled }, storageArea);
  return settings.syncEnabled;
}
