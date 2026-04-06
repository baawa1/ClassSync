import {
  bootstrapPopup,
  getPopupElements,
  renderPopupError,
  renderPopupState
} from "./popup";

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("popup", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <label>
        <input id="sync-toggle" type="checkbox" />
      </label>
      <p id="sync-status"></p>
    `;
  });

  it("finds the required popup elements", () => {
    const { toggle, status } = getPopupElements(document);

    expect(toggle.id).toBe("sync-toggle");
    expect(status.id).toBe("sync-status");
  });

  it("renders the enabled state copy", () => {
    const elements = getPopupElements(document);
    renderPopupState(elements, true);

    expect(elements.toggle.checked).toBe(true);
    expect(elements.status.textContent).toBe(
      "Class sync is on for Webflow Designer."
    );
  });

  it("renders the disabled state copy", () => {
    const elements = getPopupElements(document);
    renderPopupState(elements, false);

    expect(elements.toggle.checked).toBe(false);
    expect(elements.status.textContent).toBe(
      "Class sync is off for Webflow Designer."
    );
  });

  it("renders the save error copy", () => {
    const elements = getPopupElements(document);
    renderPopupError(elements);

    expect(elements.status.textContent).toBe(
      "Could not save your setting. Keeping the previous value."
    );
  });

  it("boots with the persisted disabled state", async () => {
    const elements = await bootstrapPopup(document, {
      readSyncEnabled: jest.fn(async () => false),
      writeSyncEnabled: jest.fn(async (enabled: boolean) => enabled)
    });

    expect(elements.toggle.checked).toBe(false);
    expect(elements.status.textContent).toBe(
      "Class sync is off for Webflow Designer."
    );
  });

  it("persists toggle changes immediately", async () => {
    const writeSyncEnabled = jest.fn(async (enabled: boolean) => enabled);
    const elements = await bootstrapPopup(document, {
      readSyncEnabled: jest.fn(async () => true),
      writeSyncEnabled
    });

    elements.toggle.checked = false;
    elements.toggle.dispatchEvent(new Event("change"));
    await flushMicrotasks();

    expect(writeSyncEnabled).toHaveBeenCalledWith(false);
    expect(elements.status.textContent).toBe(
      "Class sync is off for Webflow Designer."
    );
  });

  it("reverts the UI when saving fails", async () => {
    const elements = await bootstrapPopup(document, {
      readSyncEnabled: jest.fn(async () => true),
      writeSyncEnabled: jest.fn(async () => {
        throw new Error("write failed");
      })
    });

    elements.toggle.checked = false;
    elements.toggle.dispatchEvent(new Event("change"));
    await flushMicrotasks();

    expect(elements.toggle.checked).toBe(true);
    expect(elements.status.textContent).toBe(
      "Could not save your setting. Keeping the previous value."
    );
  });
});
