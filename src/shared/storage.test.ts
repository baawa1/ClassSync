import {
  getDefaultExtensionSettings,
  readExtensionSettings,
  readSyncEnabled,
  writeExtensionSettings,
  writeSyncEnabled,
  type StorageAreaLike
} from "./storage";
import { SYNC_ENABLED_STORAGE_KEY } from "./constants";

interface FakeStorageArea extends StorageAreaLike {
  state: Record<string, unknown>;
}

function createStorageArea(
  initialState: Record<string, unknown> = {}
): FakeStorageArea {
  const state = { ...initialState };

  return {
    state,
    get: jest.fn(async (keys?: string | string[] | null) => {
      if (!keys) {
        return { ...state };
      }

      if (typeof keys === "string") {
        return { [keys]: state[keys] };
      }

      return keys.reduce<Record<string, unknown>>((accumulator, key) => {
        accumulator[key] = state[key];
        return accumulator;
      }, {});
    }),
    set: jest.fn(async (items: Record<string, unknown>) => {
      Object.assign(state, items);
    })
  };
}

describe("storage", () => {
  it("returns the default settings shape", () => {
    expect(getDefaultExtensionSettings()).toEqual({ syncEnabled: true });
  });

  it("falls back to the default when no value has been saved", async () => {
    const storageArea = createStorageArea();

    await expect(readExtensionSettings(storageArea)).resolves.toEqual({
      syncEnabled: true
    });
  });

  it("reads a persisted disabled state", async () => {
    const storageArea = createStorageArea({
      [SYNC_ENABLED_STORAGE_KEY]: false
    });

    await expect(readSyncEnabled(storageArea)).resolves.toBe(false);
  });

  it("writes the sync-enabled value to storage", async () => {
    const storageArea = createStorageArea();

    await expect(writeSyncEnabled(false, storageArea)).resolves.toBe(false);
    expect(storageArea.state[SYNC_ENABLED_STORAGE_KEY]).toBe(false);
  });

  it("returns the written settings payload", async () => {
    const storageArea = createStorageArea();

    await expect(
      writeExtensionSettings({ syncEnabled: false }, storageArea)
    ).resolves.toEqual({
      syncEnabled: false
    });
  });

  it("falls back to the default when storage reads fail", async () => {
    const storageArea = createStorageArea();
    storageArea.get = jest.fn(async () => {
      throw new Error("read failed");
    });

    await expect(readExtensionSettings(storageArea)).resolves.toEqual({
      syncEnabled: true
    });
  });

  it("propagates storage write failures", async () => {
    const storageArea = createStorageArea();
    storageArea.set = jest.fn(async () => {
      throw new Error("write failed");
    });

    await expect(writeSyncEnabled(false, storageArea)).rejects.toThrow(
      "write failed"
    );
  });
});
