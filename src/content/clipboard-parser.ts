import type {
  SyncResult,
  WebflowClipboardPayloadData,
  WebflowClipboardPayload,
  WebflowStyleDefinition
} from "../shared/types";

export interface ClipboardDataLike {
  types?: ArrayLike<string>;
  getData: (format: string) => string;
}

export interface ClipboardInspectionPassThrough {
  outcome: "non-webflow" | "invalid-json" | "unsupported-payload";
}

export interface ClipboardInspectionSuccess {
  outcome: "valid-webflow-payload";
  payload: WebflowClipboardPayload;
  rawPayload: string;
  incomingClassNames: string[];
  incomingStyleDefinitions: WebflowStyleDefinition[];
}

export type ClipboardInspection =
  | ClipboardInspectionPassThrough
  | ClipboardInspectionSuccess;

export interface ClipboardMutationResult extends SyncResult {
  payload: WebflowClipboardPayload;
}

function toStringArray(values?: ArrayLike<string>): string[] {
  if (!values) {
    return [];
  }

  return Array.from(values);
}

export function hasClipboardFormat(
  clipboardData: ClipboardDataLike,
  format: string
): boolean {
  return toStringArray(clipboardData.types).includes(format);
}

export function readClipboardJsonText(
  clipboardData: ClipboardDataLike
): string | null {
  if (!hasClipboardFormat(clipboardData, "application/json")) {
    return null;
  }

  const rawPayload = clipboardData.getData("application/json").trim();
  return rawPayload.length > 0 ? rawPayload : null;
}

export function parseJsonSafely(rawPayload: string): unknown | null {
  try {
    return JSON.parse(rawPayload) as unknown;
  } catch {
    return null;
  }
}

export function isWebflowStyleDefinition(
  value: unknown
): value is WebflowStyleDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as WebflowStyleDefinition).name === "string" &&
    (value as WebflowStyleDefinition).name.trim().length > 0
  );
}

export function isWebflowClipboardPayload(
  value: unknown
): value is WebflowClipboardPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const payload = value as Partial<WebflowClipboardPayload>;
  return (
    payload.type === "@webflow/XscpData" &&
    typeof payload.payload === "object" &&
    payload.payload !== null &&
    Array.isArray((payload.payload as Partial<WebflowClipboardPayloadData>).nodes) &&
    Array.isArray((payload.payload as Partial<WebflowClipboardPayloadData>).styles) &&
    (payload.payload as Partial<WebflowClipboardPayloadData>).styles!.every(
      (styleDefinition) =>
      isWebflowStyleDefinition(styleDefinition)
    )
  );
}

export function extractIncomingStyleDefinitions(
  payload: WebflowClipboardPayload
): WebflowStyleDefinition[] {
  return payload.payload.styles.slice();
}

export function extractIncomingClassNames(
  payload: WebflowClipboardPayload
): string[] {
  const seenClassNames = new Set<string>();

  for (const styleDefinition of payload.payload.styles) {
    if (!seenClassNames.has(styleDefinition.name)) {
      seenClassNames.add(styleDefinition.name);
    }
  }

  return Array.from(seenClassNames);
}

export function inspectClipboardData(
  clipboardData: ClipboardDataLike | null | undefined
): ClipboardInspection {
  if (!clipboardData) {
    return { outcome: "non-webflow" };
  }

  const rawPayload = readClipboardJsonText(clipboardData);
  if (!rawPayload) {
    return { outcome: "non-webflow" };
  }

  const parsedPayload = parseJsonSafely(rawPayload);
  if (!parsedPayload) {
    return { outcome: "invalid-json" };
  }

  if (!isWebflowClipboardPayload(parsedPayload)) {
    return { outcome: "unsupported-payload" };
  }

  return {
    outcome: "valid-webflow-payload",
    payload: parsedPayload,
    rawPayload,
    incomingClassNames: extractIncomingClassNames(parsedPayload),
    incomingStyleDefinitions: extractIncomingStyleDefinitions(parsedPayload)
  };
}

export function createExactClassNameSet(classNames: Iterable<string>): Set<string> {
  const normalizedClassNames = new Set<string>();

  for (const className of classNames) {
    if (typeof className === "string" && className.length > 0) {
      normalizedClassNames.add(className);
    }
  }

  return normalizedClassNames;
}

export function serializeClipboardPayload(
  payload: WebflowClipboardPayload
): string {
  return JSON.stringify(payload);
}

export function removeMatchingStyleDefinitions(
  payload: WebflowClipboardPayload,
  existingClassNames: ReadonlySet<string>
): ClipboardMutationResult {
  const syncedClassNames: string[] = [];
  const seenMatches = new Set<string>();
  const styles = payload.payload.styles.filter((styleDefinition) => {
    const isMatch = existingClassNames.has(styleDefinition.name);
    if (isMatch && !seenMatches.has(styleDefinition.name)) {
      seenMatches.add(styleDefinition.name);
      syncedClassNames.push(styleDefinition.name);
    }

    return !isMatch;
  });

  const mutatedPayload: WebflowClipboardPayload = {
    ...payload,
    payload: {
      ...payload.payload,
      styles
    }
  };

  return {
    payload: mutatedPayload,
    syncedClassNames,
    matchedCount: syncedClassNames.length,
    payloadModified: styles.length !== payload.payload.styles.length,
    serializedPayload: serializeClipboardPayload(mutatedPayload)
  };
}
