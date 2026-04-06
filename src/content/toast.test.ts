import {
  dismissToast,
  formatSyncedToastMessage,
  getOrCreateToastContainer,
  showToast
} from "./toast";
import { TOAST_CONTAINER_ID } from "../shared/constants";

describe("toast", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    dismissToast(document);
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("formats synced messages with class names when the list is readable", () => {
    expect(formatSyncedToastMessage(["button", "card"], 2)).toBe(
      "Synced 2 classes: button, card"
    );
    expect(formatSyncedToastMessage(["button"], 1)).toBe(
      "Synced 1 class: button"
    );
  });

  it("falls back to count-only synced messages above the name threshold", () => {
    expect(
      formatSyncedToastMessage(["button", "card", "heading", "hero", "stack"], 5)
    ).toBe("Synced 5 classes.");
  });

  it("creates only one toast container and replaces existing toasts", () => {
    const firstToast = showToast(
      { message: "First", variant: "success" },
      document,
      3500
    );
    const secondToast = showToast(
      { message: "Second", variant: "sync" },
      document,
      3500
    );

    expect(firstToast).not.toBeNull();
    expect(secondToast).not.toBeNull();
    expect(document.querySelectorAll(`#${TOAST_CONTAINER_ID}`).length).toBe(1);
    expect(document.querySelectorAll(`#${TOAST_CONTAINER_ID} > div`).length).toBe(1);
    expect(document.getElementById(TOAST_CONTAINER_ID)?.textContent).toBe("Second");
  });

  it("removes the toast container after the lifecycle ends", () => {
    showToast({ message: "Done", variant: "success" }, document, 3500);
    expect(getOrCreateToastContainer(document).textContent).toBe("Done");

    jest.advanceTimersByTime(3500);

    expect(document.getElementById(TOAST_CONTAINER_ID)).toBeNull();
  });

  it("cleans up immediately when dismissing manually", () => {
    showToast({ message: "Done", variant: "success" }, document, 3500);

    dismissToast(document);

    expect(document.getElementById(TOAST_CONTAINER_ID)).toBeNull();
  });
});
