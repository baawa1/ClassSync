import { DEFAULT_SYNC_ENABLED } from "../shared/constants";
import { readSyncEnabled, writeSyncEnabled } from "../shared/storage";

export interface PopupElements {
  toggle: HTMLInputElement;
  status: HTMLElement;
}

export interface PopupDependencies {
  readSyncEnabled: () => Promise<boolean>;
  writeSyncEnabled: (enabled: boolean) => Promise<boolean>;
}

const defaultPopupDependencies: PopupDependencies = {
  readSyncEnabled,
  writeSyncEnabled
};

export function getPopupElements(doc: Document = document): PopupElements {
  const toggle = doc.getElementById("sync-toggle");
  const status = doc.getElementById("sync-status");

  if (!(toggle instanceof HTMLInputElement) || !(status instanceof HTMLElement)) {
    throw new Error("Popup UI is missing required elements.");
  }

  return { toggle, status };
}

export function renderPopupState(
  elements: PopupElements,
  enabled: boolean = DEFAULT_SYNC_ENABLED
): void {
  elements.toggle.checked = enabled;
  elements.status.textContent = enabled
    ? "Class sync is on for Webflow Designer."
    : "Class sync is off for Webflow Designer.";
}

export function renderPopupError(elements: PopupElements): void {
  elements.status.textContent =
    "Could not save your setting. Keeping the previous value.";
}

export async function bootstrapPopup(
  doc: Document = document,
  dependencies: PopupDependencies = defaultPopupDependencies
): Promise<PopupElements> {
  const elements = getPopupElements(doc);

  elements.toggle.disabled = true;
  elements.status.textContent = "Loading saved setting...";

  let currentSyncEnabled = await dependencies.readSyncEnabled();
  renderPopupState(elements, currentSyncEnabled);
  elements.toggle.disabled = false;

  elements.toggle.addEventListener("change", async () => {
    const nextSyncEnabled = elements.toggle.checked;
    elements.toggle.disabled = true;

    try {
      currentSyncEnabled = await dependencies.writeSyncEnabled(nextSyncEnabled);
      renderPopupState(elements, currentSyncEnabled);
    } catch {
      renderPopupState(elements, currentSyncEnabled);
      renderPopupError(elements);
    } finally {
      elements.toggle.disabled = false;
    }
  });

  return elements;
}

export function canBootstrapPopup(doc: Document = document): boolean {
  return (
    doc.getElementById("sync-toggle") instanceof HTMLInputElement &&
    doc.getElementById("sync-status") instanceof HTMLElement
  );
}

if (typeof document !== "undefined" && canBootstrapPopup(document)) {
  void bootstrapPopup(document);
}
