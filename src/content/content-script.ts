import {
  CONTENT_SCRIPT_READY_ATTRIBUTE,
  SYNC_ENABLED_ATTRIBUTE,
  WEBFLOW_DESIGNER_HOST_SUFFIX
} from "../shared/constants";
import { logDebug, logError, logWarn } from "../shared/logger";
import { readSyncEnabled } from "../shared/storage";
import {
  createExactClassNameSet,
  inspectClipboardData,
  removeMatchingStyleDefinitions,
  type ClipboardInspection,
  type ClipboardMutationResult,
  type ClipboardDataLike
} from "./clipboard-parser";
import {
  applyModifiedPayloadToPasteEvent,
  type MutableClipboardDataLike,
  type PasteExecutionResult
} from "./paste-executor";
import { formatSyncedToastMessage, showToast } from "./toast";
import { discoverProjectClassNames, injectBridgeScript } from "./webflow-bridge";
import type {
  BridgeResponseMessage,
  ToastNotification,
  WebflowClipboardPayload
} from "../shared/types";

type LocationLike = Pick<Location, "hostname" | "href">;

export interface ClipboardEventLike {
  clipboardData: MutableClipboardDataLike | null;
  preventDefault: () => void;
}

export interface ContentScriptDependencies {
  readSyncEnabled: () => Promise<boolean>;
  inspectClipboardData: (clipboardData: ClipboardDataLike | null) => ClipboardInspection;
  discoverProjectClassNames: () => Promise<BridgeResponseMessage>;
  createExactClassNameSet: (classNames: Iterable<string>) => Set<string>;
  removeMatchingStyleDefinitions: (
    payload: WebflowClipboardPayload,
    existingClassNames: ReadonlySet<string>
  ) => ClipboardMutationResult;
  applyModifiedPayloadToPasteEvent: (
    event: ClipboardEventLike,
    serializedPayload: string
  ) => PasteExecutionResult;
  showToast: (notification: ToastNotification) => void;
}

export type ContentScriptStatus = "ready" | "disabled" | "skipped";

export interface PasteHandlingResult {
  outcome:
    | "pass-through"
    | "no-match"
    | "synced"
    | "mutation-skipped"
    | "mutation-failed";
  reason?:
    | "non-webflow"
    | "invalid-json"
    | "unsupported-payload"
    | "class-discovery-failed";
  syncedClassNames?: string[];
  matchedCount?: number;
  bridgeSource?: BridgeResponseMessage["source"];
}

const defaultContentScriptDependencies: ContentScriptDependencies = {
  readSyncEnabled,
  inspectClipboardData,
  discoverProjectClassNames,
  createExactClassNameSet,
  removeMatchingStyleDefinitions,
  applyModifiedPayloadToPasteEvent,
  showToast
};

export function isWebflowDesignerLocation(locationLike: LocationLike): boolean {
  return locationLike.hostname.endsWith(WEBFLOW_DESIGNER_HOST_SUFFIX);
}

export function createPlaceholderPasteHandler(): EventListener {
  return (event: Event) => {
    inspectPasteEvent(event as unknown as ClipboardEventLike);
  };
}

export function inspectPasteEvent(
  event: ClipboardEventLike,
  inspectClipboardDataDependency: ContentScriptDependencies["inspectClipboardData"] = inspectClipboardData
): ClipboardInspection {
  const inspection = inspectClipboardDataDependency(event.clipboardData);

  logDebug("Inspected paste event.", {
    clipboardTypes: event.clipboardData?.types
      ? Array.from(event.clipboardData.types)
      : [],
    inspectionOutcome: inspection.outcome
  });

  return inspection;
}

export function createToastNotificationForPasteResult(
  result: PasteHandlingResult
): ToastNotification | null {
  if (result.outcome === "synced") {
    return {
      variant: "sync",
      message: formatSyncedToastMessage(
        result.syncedClassNames ?? [],
        result.matchedCount ?? 0
      )
    };
  }

  if (result.outcome === "no-match") {
    return {
      variant: "success",
      message: "Paste completed successfully."
    };
  }

  return null;
}

function summarizeExactClassMatches(
  incomingClassNames: string[],
  existingClassNames: ReadonlySet<string>
): {
  matchedClassNames: string[];
  unmatchedClassNames: string[];
} {
  const matchedClassNames: string[] = [];
  const unmatchedClassNames: string[] = [];

  for (const className of incomingClassNames) {
    if (existingClassNames.has(className)) {
      matchedClassNames.push(className);
    } else {
      unmatchedClassNames.push(className);
    }
  }

  return {
    matchedClassNames,
    unmatchedClassNames
  };
}

export async function handlePasteEvent(
  event: ClipboardEventLike,
  dependencies: Pick<
    ContentScriptDependencies,
    | "inspectClipboardData"
    | "discoverProjectClassNames"
    | "createExactClassNameSet"
    | "removeMatchingStyleDefinitions"
    | "applyModifiedPayloadToPasteEvent"
  > = defaultContentScriptDependencies
): Promise<PasteHandlingResult> {
  const inspection = inspectPasteEvent(event, dependencies.inspectClipboardData);

  if (inspection.outcome !== "valid-webflow-payload") {
    logDebug("Allowing paste to pass through.", {
      reason: inspection.outcome
    });
    return {
      outcome: "pass-through",
      reason: inspection.outcome
    };
  }

  let bridgeResponse: BridgeResponseMessage;
  try {
    logDebug("Starting class discovery for valid Webflow payload.", {
      incomingClassNames: inspection.incomingClassNames,
      incomingStyleCount: inspection.incomingStyleDefinitions.length
    });
    bridgeResponse = await dependencies.discoverProjectClassNames();
    logDebug("Discovered project classes.", {
      source: bridgeResponse.source,
      classCount: bridgeResponse.classNames.length,
      classNamesPreview: bridgeResponse.classNames.slice(0, 12)
    });
  } catch {
    logError("Class discovery failed. Falling back to normal paste.");
    return {
      outcome: "pass-through",
      reason: "class-discovery-failed"
    };
  }

  const existingClassNames = dependencies.createExactClassNameSet(
    bridgeResponse.classNames
  );
  const classMatchSummary = summarizeExactClassMatches(
    inspection.incomingClassNames,
    existingClassNames
  );

  logDebug("Computed exact incoming-vs-project class matches.", {
    incomingClassNames: inspection.incomingClassNames,
    matchedClassNames: classMatchSummary.matchedClassNames,
    unmatchedClassNames: classMatchSummary.unmatchedClassNames
  });

  const mutationResult = dependencies.removeMatchingStyleDefinitions(
    inspection.payload,
    existingClassNames
  );

  logDebug("Computed exact-match mutation result.", {
    matchedCount: mutationResult.matchedCount,
    syncedClassNames: mutationResult.syncedClassNames,
    payloadModified: mutationResult.payloadModified
  });

  if (!mutationResult.payloadModified) {
    logDebug("No matching classes found. Leaving Webflow payload unchanged.");
    return {
      outcome: "no-match",
      syncedClassNames: [],
      matchedCount: 0,
      bridgeSource: bridgeResponse.source
    };
  }

  const executionResult = dependencies.applyModifiedPayloadToPasteEvent(
    event,
    mutationResult.serializedPayload ?? inspection.rawPayload
  );

  logDebug("Attempted to apply modified payload to paste event.", executionResult);

  if (executionResult.status !== "applied") {
    logWarn("Modified payload was not applied. Falling back to normal Webflow paste.", {
      executionResult,
      matchedCount: mutationResult.matchedCount,
      syncedClassNames: mutationResult.syncedClassNames
    });
    return {
      outcome:
        executionResult.status === "failed"
          ? "mutation-failed"
          : "mutation-skipped",
      syncedClassNames: mutationResult.syncedClassNames,
      matchedCount: mutationResult.matchedCount,
      bridgeSource: bridgeResponse.source
    };
  }

  logDebug("Applied synced payload successfully.", {
    matchedCount: mutationResult.matchedCount,
    syncedClassNames: mutationResult.syncedClassNames
  });

  return {
    outcome: "synced",
    syncedClassNames: mutationResult.syncedClassNames,
    matchedCount: mutationResult.matchedCount,
    bridgeSource: bridgeResponse.source
  };
}

export async function bootstrapContentScript(
  doc: Document = document,
  locationLike: LocationLike = window.location,
  dependencies: ContentScriptDependencies = defaultContentScriptDependencies
): Promise<ContentScriptStatus> {
  if (!isWebflowDesignerLocation(locationLike)) {
    logDebug("Skipping content script bootstrap for unsupported host.", {
      hostname: locationLike.hostname,
      href: locationLike.href
    });
    return "skipped";
  }

  logDebug("Bootstrapping content script.", {
    hostname: locationLike.hostname,
    href: locationLike.href,
    inTopWindow: globalThis.window?.top === globalThis.window
  });

  const syncEnabled = await dependencies.readSyncEnabled();
  if (!syncEnabled) {
    logDebug("Content script initialized in disabled mode.");
    doc.documentElement?.setAttribute(CONTENT_SCRIPT_READY_ATTRIBUTE, "disabled");
    doc.documentElement?.setAttribute(SYNC_ENABLED_ATTRIBUTE, "false");
    return "disabled";
  }

  injectBridgeScript(doc);
  doc.documentElement?.setAttribute(SYNC_ENABLED_ATTRIBUTE, "true");
  logDebug("Ensured page-context bridge script is injected.");
  doc.documentElement?.setAttribute(CONTENT_SCRIPT_READY_ATTRIBUTE, "ready");
  return "ready";
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  void bootstrapContentScript(document, window.location);
}
