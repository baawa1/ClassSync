import type { ClipboardDataLike } from "./clipboard-parser";
import { logDebug, logWarn } from "../shared/logger";

export interface MutableClipboardDataLike extends ClipboardDataLike {
  clearData?: (format?: string) => void;
  setData?: (format: string, data: string) => void;
}

export interface PasteExecutionEventLike {
  clipboardData: MutableClipboardDataLike | null;
}

export interface PasteExecutionResult {
  status: "applied" | "skipped" | "failed";
  method: "event-clipboard" | "none";
}

export function canApplyModifiedPayloadToPasteEvent(
  event: PasteExecutionEventLike
): boolean {
  const canApply = Boolean(event.clipboardData);
  logDebug("Checked whether paste event clipboard is writable.", {
    canApply,
    hasSetData: typeof event.clipboardData?.setData === "function"
  });
  return canApply;
}

function patchClipboardGetData(
  clipboardData: MutableClipboardDataLike,
  serializedPayload: string
): boolean {
  const originalGetData = clipboardData.getData.bind(clipboardData);
  const patchedGetData = (format: string) =>
    format === "application/json" ? serializedPayload : originalGetData(format);

  try {
    Object.defineProperty(clipboardData, "getData", {
      configurable: true,
      value: patchedGetData
    });
    return clipboardData.getData("application/json") === serializedPayload;
  } catch {
    try {
      clipboardData.getData = patchedGetData;
      return clipboardData.getData("application/json") === serializedPayload;
    } catch {
      return false;
    }
  }
}

export function applyModifiedPayloadToPasteEvent(
  event: PasteExecutionEventLike,
  serializedPayload: string
): PasteExecutionResult {
  if (!canApplyModifiedPayloadToPasteEvent(event)) {
    logWarn("Paste event clipboard is unavailable. Cannot apply modified payload.");
    return {
      status: "skipped",
      method: "none"
    };
  }

  let patchedGetData = false;
  let wroteClipboardData = false;

  try {
    if (event.clipboardData) {
      patchedGetData = patchClipboardGetData(
        event.clipboardData,
        serializedPayload
      );
    }
  } catch {
    patchedGetData = false;
  }

  if (typeof event.clipboardData?.setData === "function") {
    try {
      event.clipboardData.clearData?.("application/json");
      event.clipboardData.setData("application/json", serializedPayload);
      wroteClipboardData = true;
    } catch {
      logWarn("Writing modified payload through clipboard setData threw an error.");
    }
  }

  if (!patchedGetData && !wroteClipboardData) {
    logWarn(
      "Could not patch clipboard getData or write clipboard data for this paste event."
    );
    return {
      status: "failed",
      method: "none"
    };
  }

  logDebug("Applied modified payload to event clipboard data.", {
    patchedGetData,
    wroteClipboardData
  });

  return {
    status: "applied",
    method: "event-clipboard"
  };
}
