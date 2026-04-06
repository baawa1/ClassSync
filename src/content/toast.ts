import {
  TOAST_CLASS_NAME_LIMIT,
  TOAST_CONTAINER_ID,
  TOAST_DURATION_MS
} from "../shared/constants";
import type { ToastNotification } from "../shared/types";

type TimeoutHandle = ReturnType<typeof globalThis.setTimeout>;

const activeToastTimers = new WeakMap<Document, TimeoutHandle>();

export function formatSyncedToastMessage(
  syncedClassNames: string[],
  matchedCount: number,
  classNameLimit: number = TOAST_CLASS_NAME_LIMIT
): string {
  const suffix = matchedCount === 1 ? "class" : "classes";

  if (
    matchedCount > 0 &&
    matchedCount <= classNameLimit &&
    syncedClassNames.length >= matchedCount
  ) {
    return `Synced ${matchedCount} ${suffix}: ${syncedClassNames
      .slice(0, matchedCount)
      .join(", ")}`;
  }

  return `Synced ${matchedCount} ${suffix}.`;
}

export function getOrCreateToastContainer(
  doc: Document = document
): HTMLDivElement {
  const existingContainer = doc.getElementById(TOAST_CONTAINER_ID);
  if (existingContainer instanceof HTMLDivElement) {
    return existingContainer;
  }

  const container = doc.createElement("div");
  container.id = TOAST_CONTAINER_ID;
  container.setAttribute("aria-live", "polite");
  container.style.position = "fixed";
  container.style.top = "24px";
  container.style.right = "24px";
  container.style.zIndex = "2147483647";
  container.style.pointerEvents = "none";
  container.style.display = "grid";
  container.style.gap = "12px";

  doc.body.appendChild(container);
  return container;
}

function getToastBackground(variant: ToastNotification["variant"]): string {
  switch (variant) {
    case "sync":
      return "#0f766e";
    case "error":
      return "#991b1b";
    case "success":
    default:
      return "#1e293b";
  }
}

export function dismissToast(doc: Document = document): void {
  const activeTimer = activeToastTimers.get(doc);
  if (activeTimer) {
    globalThis.clearTimeout(activeTimer);
    activeToastTimers.delete(doc);
  }

  const container = doc.getElementById(TOAST_CONTAINER_ID);
  container?.remove();
}

export function showToast(
  notification: ToastNotification,
  doc: Document = document,
  durationMs: number = TOAST_DURATION_MS
): HTMLDivElement | null {
  if (!doc.body) {
    return null;
  }

  dismissToast(doc);
  const container = getOrCreateToastContainer(doc);

  const toast = doc.createElement("div");
  toast.setAttribute("role", "status");
  toast.style.maxWidth = "320px";
  toast.style.padding = "12px 14px";
  toast.style.borderRadius = "14px";
  toast.style.background = getToastBackground(notification.variant);
  toast.style.color = "#ffffff";
  toast.style.boxShadow = "0 12px 30px rgba(15, 23, 42, 0.24)";
  toast.style.fontFamily =
    "\"Segoe UI\", ui-sans-serif, system-ui, sans-serif";
  toast.style.fontSize = "13px";
  toast.style.fontWeight = "600";
  toast.style.lineHeight = "1.45";
  toast.style.opacity = "1";
  toast.style.transform = "translateY(0)";
  toast.style.transition = "opacity 160ms ease, transform 160ms ease";
  toast.textContent = notification.message;

  container.appendChild(toast);

  const timeoutHandle = globalThis.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-6px)";
    container.remove();
    activeToastTimers.delete(doc);
  }, durationMs);

  activeToastTimers.set(doc, timeoutHandle);
  return toast;
}
