import {
  BRIDGE_RESPONSE_TIMEOUT_MS,
  BRIDGE_SCRIPT_ELEMENT_ID,
  BRIDGE_REQUEST_EVENT,
  BRIDGE_RESPONSE_EVENT,
  SYNC_ENABLED_ATTRIBUTE
} from "../shared/constants";
import { logDebug, logError, logWarn } from "../shared/logger";
import {
  createExactClassNameSet,
  inspectClipboardData,
  removeMatchingStyleDefinitions
} from "./clipboard-parser";
import { applyModifiedPayloadToPasteEvent } from "./paste-executor";
import { formatSyncedToastMessage, showToast } from "./toast";
import type {
  BridgeResponseSource,
  BridgeRequestMessage,
  BridgeResponseMessage
} from "../shared/types";

type BridgeWindow = Window & {
  __WEBFLOW_CLASS_SYNC_BRIDGE_INSTALLED__?: boolean;
  __WEBFLOW_CLASS_SYNC_PASTE_HANDLER_INSTALLED__?: boolean;
  webflow?: {
    getAllStyles?: () => unknown;
  };
  Webflow?: {
    getAllStyles?: () => unknown;
  };
};

export interface RuntimeLike {
  getURL: (path: string) => string;
}

interface StylesProviderCandidate {
  label: string;
  getAllStyles: () => unknown;
}

function safeReadProperty(
  value: object,
  propertyName: string
): unknown {
  try {
    return Reflect.get(value, propertyName);
  } catch {
    return undefined;
  }
}

function safeReadFunctionProperty(
  value: object,
  propertyName: string
): (() => unknown) | null {
  const propertyValue = safeReadProperty(value, propertyName);
  return typeof propertyValue === "function"
    ? (propertyValue as () => unknown)
    : null;
}

export function extractClassNamesFromWebflowStyles(styles: unknown): string[] {
  if (!Array.isArray(styles)) {
    return [];
  }

  const classNames = new Set<string>();

  for (const styleEntry of styles) {
    if (typeof styleEntry === "string" && styleEntry.length > 0) {
      classNames.add(styleEntry);
      continue;
    }

    if (
      typeof styleEntry === "object" &&
      styleEntry !== null &&
      typeof (styleEntry as { name?: unknown }).name === "string"
    ) {
      classNames.add((styleEntry as { name: string }).name);
    }
  }

  return Array.from(classNames).sort();
}

function appendSameOriginWindow(
  windows: Array<{ label: string; value: Window }>,
  visited: Set<Window>,
  candidate: Window | null | undefined,
  label: string
): void {
  if (!candidate || visited.has(candidate)) {
    return;
  }

  try {
    void candidate.location.href;
    void candidate.document;
    visited.add(candidate);
    windows.push({ label, value: candidate });
  } catch {
    // Ignore cross-origin windows.
  }
}

function collectSameOriginChildWindows(
  candidate: Window,
  candidateLabel: string,
  windows: Array<{ label: string; value: Window }>,
  visited: Set<Window>
): void {
  let frameCount = 0;

  try {
    frameCount = candidate.frames.length;
  } catch {
    return;
  }

  for (let index = 0; index < frameCount; index += 1) {
    let childWindow: Window | null = null;

    try {
      childWindow = candidate.frames[index];
    } catch {
      childWindow = null;
    }

    appendSameOriginWindow(
      windows,
      visited,
      childWindow,
      `${candidateLabel}.frames[${index}]`
    );

    if (childWindow) {
      collectSameOriginChildWindows(
        childWindow,
        `${candidateLabel}.frames[${index}]`,
        windows,
        visited
      );
    }
  }
}

function getSameOriginWindows(win: Window): Array<{ label: string; value: Window }> {
  const windows: Array<{ label: string; value: Window }> = [];
  const visited = new Set<Window>();

  appendSameOriginWindow(windows, visited, win, "window");

  try {
    if (win.top && win.top !== win) {
      appendSameOriginWindow(windows, visited, win.top, "window.top");
    }
  } catch {
    // Ignore cross-origin top access.
  }

  try {
    let currentWindow: Window | null = win.parent;
    let depth = 0;

    while (currentWindow && currentWindow !== win && depth < 10) {
      appendSameOriginWindow(windows, visited, currentWindow, `window.parent[${depth}]`);
      if (currentWindow === currentWindow.parent) {
        break;
      }
      currentWindow = currentWindow.parent;
      depth += 1;
    }
  } catch {
    // Ignore cross-origin parent access.
  }

  for (const candidateWindow of [...windows]) {
    collectSameOriginChildWindows(
      candidateWindow.value,
      candidateWindow.label,
      windows,
      visited
    );
  }

  return windows;
}

function findStylesProviderCandidate(win: Window): StylesProviderCandidate | null {
  for (const candidateWindow of getSameOriginWindows(win)) {
    const webflowProperty = safeReadProperty(
      candidateWindow.value as unknown as object,
      "webflow"
    );
    const webflowGetAllStyles =
      webflowProperty && typeof webflowProperty === "object"
        ? safeReadFunctionProperty(webflowProperty, "getAllStyles")
        : null;

    const WebflowProperty = safeReadProperty(
      candidateWindow.value as unknown as object,
      "Webflow"
    );
    const WebflowGetAllStyles =
      WebflowProperty && typeof WebflowProperty === "object"
        ? safeReadFunctionProperty(WebflowProperty, "getAllStyles")
        : null;

    const directGetAllStyles = webflowGetAllStyles ?? WebflowGetAllStyles;

    if (typeof directGetAllStyles === "function") {
      return {
        label: webflowGetAllStyles
          ? `${candidateWindow.label}.webflow`
          : `${candidateWindow.label}.Webflow`,
        getAllStyles: directGetAllStyles
      };
    }

    for (const propertyName of Object.getOwnPropertyNames(candidateWindow.value)) {
      let propertyValue: unknown;

      try {
        propertyValue = (
          candidateWindow.value as unknown as Record<string, unknown>
        )[propertyName];
      } catch {
        continue;
      }

      const getAllStyles =
        typeof propertyValue === "object" && propertyValue !== null
          ? safeReadFunctionProperty(propertyValue, "getAllStyles")
          : null;

      if (getAllStyles) {
        return {
          label: `${candidateWindow.label}.${propertyName}`,
          getAllStyles
        };
      }
    }
  }

  return null;
}

export function readProjectClassNamesFromWebflowApi(
  win: Window = window
): string[] | null {
  const stylesProvider = findStylesProviderCandidate(win);

  if (!stylesProvider) {
    logDebug("Webflow runtime API is unavailable in page context.");
    return null;
  }

  try {
    const classNames = extractClassNamesFromWebflowStyles(
      stylesProvider.getAllStyles()
    );
    logDebug("Read project classes from Webflow runtime API.", {
      classCount: classNames.length,
      provider: stylesProvider.label
    });
    return classNames.length > 0 ? classNames : null;
  } catch {
    logWarn("Failed to read classes from Webflow runtime API.");
    return null;
  }
}

function collectClassNamesFromRoot(
  root: ParentNode,
  classNames: Set<string>
): void {
  if (root instanceof Element && root.classList.length > 0) {
    for (const className of Array.from(root.classList)) {
      classNames.add(className);
    }
  }

  for (const element of Array.from(root.querySelectorAll<HTMLElement>("[class]"))) {
    for (const className of Array.from(element.classList)) {
      classNames.add(className);
    }
  }
}

function collectClassNamesFromShadowRoots(
  root: ParentNode,
  classNames: Set<string>
): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (!element.shadowRoot) {
      continue;
    }

    collectClassNamesFromRoot(element.shadowRoot, classNames);
    collectClassNamesFromAdoptedStylesheets(element.shadowRoot, classNames);
    collectClassNamesFromShadowRoots(element.shadowRoot, classNames);
  }
}

function collectClassNamesFromStylesheetList(
  stylesheets: Iterable<CSSStyleSheet>,
  classNames: Set<string>
): void {
  for (const stylesheet of stylesheets) {
    try {
      const cssRules = stylesheet.cssRules;
      for (let index = 0; index < cssRules.length; index += 1) {
        const rule = cssRules[index];
        collectClassNamesFromCssRule(rule, classNames);
      }
    } catch {
      // Cross-origin stylesheets are expected; ignore and continue.
    }
  }
}

function collectClassNamesFromAdoptedStylesheets(
  root: Document | ShadowRoot,
  classNames: Set<string>
): void {
  if (!("adoptedStyleSheets" in root)) {
    return;
  }

  collectClassNamesFromStylesheetList(root.adoptedStyleSheets, classNames);
}

export function readProjectClassNamesFromDom(doc: Document = document): string[] {
  const classNames = new Set<string>();

  collectClassNamesFromRoot(doc, classNames);
  for (const className of readProjectClassNamesFromStylesheets(doc)) {
    classNames.add(className);
  }
  collectClassNamesFromAdoptedStylesheets(doc, classNames);
  collectClassNamesFromShadowRoots(doc, classNames);

  return Array.from(classNames).sort();
}

export function extractClassNamesFromSelectorText(selectorText: string): string[] {
  const classNames = new Set<string>();
  const classPattern = /\.(-?[_a-zA-Z]+[_a-zA-Z0-9-]*)/g;

  for (const match of selectorText.matchAll(classPattern)) {
    const className = match[1];
    if (className) {
      classNames.add(className);
    }
  }

  return Array.from(classNames);
}

function collectClassNamesFromCssRule(
  rule: CSSRule,
  classNames: Set<string>
): void {
  if ("selectorText" in rule && typeof rule.selectorText === "string") {
    for (const className of extractClassNamesFromSelectorText(rule.selectorText)) {
      classNames.add(className);
    }
  }

  if ("cssRules" in rule) {
    const nestedRules = rule.cssRules as CSSRuleList;
    for (let index = 0; index < nestedRules.length; index += 1) {
      const nestedRule = nestedRules[index];
      collectClassNamesFromCssRule(nestedRule, classNames);
    }
  }
}

export function readProjectClassNamesFromStylesheets(
  doc: Document = document
): string[] {
  const classNames = new Set<string>();
  collectClassNamesFromStylesheetList(Array.from(doc.styleSheets), classNames);

  return Array.from(classNames).sort();
}

export function readProjectClassNamesFromAccessibleDocuments(
  win: Window = window
): string[] {
  const classNames = new Set<string>();

  for (const candidateWindow of getSameOriginWindows(win)) {
    try {
      for (const className of readProjectClassNamesFromDom(candidateWindow.value.document)) {
        classNames.add(className);
      }
    } catch {
      // Ignore windows whose documents become inaccessible during discovery.
    }
  }

  return Array.from(classNames).sort();
}

function mergeDiscoveredClassNames(...classNameSets: Array<string[] | null>): string[] {
  const classNames = new Set<string>();

  for (const classNameSet of classNameSets) {
    if (!classNameSet) {
      continue;
    }

    for (const className of classNameSet) {
      classNames.add(className);
    }
  }

  return Array.from(classNames).sort();
}

function resolveBridgeResponseSource(
  webflowApiClassNames: string[] | null,
  domClassNames: string[]
): BridgeResponseSource {
  if (webflowApiClassNames && domClassNames.length > 0) {
    return "combined";
  }

  if (webflowApiClassNames) {
    return "webflow-api";
  }

  return "dom";
}

export function createBridgeResponse(
  win: Window = window,
  doc: Document = document
): BridgeResponseMessage {
  const webflowApiClassNames = readProjectClassNamesFromWebflowApi(win);
  const domClassNames = mergeDiscoveredClassNames(
    readProjectClassNamesFromAccessibleDocuments(win),
    readProjectClassNamesFromDom(doc)
  );
  const classNames = mergeDiscoveredClassNames(webflowApiClassNames, domClassNames);
  const source = resolveBridgeResponseSource(webflowApiClassNames, domClassNames);

  logDebug("Created bridge response for project class discovery.", {
    source,
    webflowApiClassCount: webflowApiClassNames?.length ?? 0,
    domClassCount: domClassNames.length,
    totalClassCount: classNames.length
  });

  return {
    type: BRIDGE_RESPONSE_EVENT,
    classNames,
    source
  };
}

export function installBridge(
  win: Window = window,
  doc: Document = document
): void {
  const bridgeWindow = win as BridgeWindow;
  if (bridgeWindow.__WEBFLOW_CLASS_SYNC_BRIDGE_INSTALLED__) {
    return;
  }

  bridgeWindow.__WEBFLOW_CLASS_SYNC_BRIDGE_INSTALLED__ = true;
  win.addEventListener(BRIDGE_REQUEST_EVENT, (event: Event) => {
    const customEvent = event as CustomEvent<BridgeRequestMessage | undefined>;
    if (customEvent.detail && customEvent.detail.type !== BRIDGE_REQUEST_EVENT) {
      return;
    }

    win.dispatchEvent(
      new CustomEvent<BridgeResponseMessage>(BRIDGE_RESPONSE_EVENT, {
        detail: createBridgeResponse(win, doc)
      })
    );
  });
}

export function injectBridgeScript(
  doc: Document = document,
  runtime: RuntimeLike | undefined = globalThis.chrome?.runtime
): boolean {
  if (!runtime || doc.getElementById(BRIDGE_SCRIPT_ELEMENT_ID)) {
    logDebug("Skipping bridge script injection.", {
      runtimeAvailable: Boolean(runtime),
      alreadyInjected: Boolean(doc.getElementById(BRIDGE_SCRIPT_ELEMENT_ID))
    });
    return false;
  }

  const bridgeScript = doc.createElement("script");
  bridgeScript.id = BRIDGE_SCRIPT_ELEMENT_ID;
  bridgeScript.src = runtime.getURL("content/webflow-bridge.js");
  bridgeScript.async = false;

  const mountTarget = doc.head ?? doc.documentElement;
  mountTarget?.appendChild(bridgeScript);
  logDebug("Injected bridge script into page context.", {
    scriptSrc: bridgeScript.src
  });
  return true;
}

export function requestProjectClassNamesFromBridge(
  win: Window = window,
  timeoutMs: number = BRIDGE_RESPONSE_TIMEOUT_MS
): Promise<BridgeResponseMessage | null> {
  return new Promise((resolve) => {
    logDebug("Requesting project classes from bridge.", { timeoutMs });
    const timeoutId = window.setTimeout(() => {
      win.removeEventListener(BRIDGE_RESPONSE_EVENT, responseListener as EventListener);
      logWarn("Bridge response timed out. Falling back to DOM discovery.");
      resolve(null);
    }, timeoutMs);

    const responseListener = (event: Event) => {
      const customEvent = event as CustomEvent<BridgeResponseMessage>;
      win.clearTimeout(timeoutId);
      win.removeEventListener(BRIDGE_RESPONSE_EVENT, responseListener as EventListener);
      logDebug("Received bridge response.", customEvent.detail);
      resolve(customEvent.detail);
    };

    win.addEventListener(BRIDGE_RESPONSE_EVENT, responseListener as EventListener, {
      once: true
    });
    win.dispatchEvent(
      new CustomEvent<BridgeRequestMessage>(BRIDGE_REQUEST_EVENT, {
        detail: { type: BRIDGE_REQUEST_EVENT }
      })
    );
  });
}

export async function discoverProjectClassNames(
  win: Window = window,
  doc: Document = document,
  runtime: RuntimeLike | undefined = globalThis.chrome?.runtime
): Promise<BridgeResponseMessage> {
  injectBridgeScript(doc, runtime);

  const bridgeResponse = await requestProjectClassNamesFromBridge(win);
  if (bridgeResponse) {
    return bridgeResponse;
  }

  logDebug("Using DOM fallback for class discovery.");
  const classNames = mergeDiscoveredClassNames(
    readProjectClassNamesFromAccessibleDocuments(win),
    readProjectClassNamesFromDom(doc)
  );
  return {
    type: BRIDGE_RESPONSE_EVENT,
    classNames,
    source: "dom"
  };
}

export function isSyncEnabledInPage(doc: Document = document): boolean {
  return doc.documentElement?.getAttribute(SYNC_ENABLED_ATTRIBUTE) !== "false";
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

export function installPagePasteHandler(
  win: Window = window,
  doc: Document = document
): void {
  const bridgeWindow = win as BridgeWindow;
  if (bridgeWindow.__WEBFLOW_CLASS_SYNC_PASTE_HANDLER_INSTALLED__) {
    return;
  }

  bridgeWindow.__WEBFLOW_CLASS_SYNC_PASTE_HANDLER_INSTALLED__ = true;
  win.addEventListener(
    "paste",
    (event: Event) => {
      try {
        const clipboardEvent = event as unknown as {
          clipboardData: Parameters<typeof inspectClipboardData>[0];
        };

        if (!isSyncEnabledInPage(doc)) {
          logDebug("Skipping page-context paste handling because sync is disabled.");
          return;
        }

        const inspection = inspectClipboardData(clipboardEvent.clipboardData);
        logDebug("Main-world inspected paste event.", {
          clipboardTypes: clipboardEvent.clipboardData?.types
            ? Array.from(clipboardEvent.clipboardData.types)
            : [],
          inspectionOutcome: inspection.outcome
        });

        if (inspection.outcome !== "valid-webflow-payload") {
          logDebug("Main-world allowing paste to pass through.", {
            reason: inspection.outcome
          });
          return;
        }

        const bridgeResponse = createBridgeResponse(win, doc);
        const existingClassNames = createExactClassNameSet(bridgeResponse.classNames);
        const classMatchSummary = summarizeExactClassMatches(
          inspection.incomingClassNames,
          existingClassNames
        );

        logDebug("Main-world discovered project classes.", {
          source: bridgeResponse.source,
          classCount: bridgeResponse.classNames.length,
          classNamesPreview: bridgeResponse.classNames.slice(0, 12)
        });
        logDebug("Main-world computed exact incoming-vs-project class matches.", {
          incomingClassNames: inspection.incomingClassNames,
          matchedClassNames: classMatchSummary.matchedClassNames,
          unmatchedClassNames: classMatchSummary.unmatchedClassNames
        });

        const mutationResult = removeMatchingStyleDefinitions(
          inspection.payload,
          existingClassNames
        );

        logDebug("Main-world computed exact-match mutation result.", {
          matchedCount: mutationResult.matchedCount,
          syncedClassNames: mutationResult.syncedClassNames,
          payloadModified: mutationResult.payloadModified
        });

        if (!mutationResult.payloadModified) {
          showToast(
            {
              variant: "success",
              message: "Paste completed successfully."
            },
            doc
          );
          return;
        }

        const executionResult = applyModifiedPayloadToPasteEvent(
          event as unknown as Parameters<typeof applyModifiedPayloadToPasteEvent>[0],
          mutationResult.serializedPayload ?? inspection.rawPayload
        );

        logDebug(
          "Main-world attempted to apply modified payload to paste event.",
          executionResult
        );

        if (executionResult.status !== "applied") {
          logWarn("Main-world could not apply modified payload.");
          return;
        }

        showToast(
          {
            variant: "sync",
            message: formatSyncedToastMessage(
              mutationResult.syncedClassNames,
              mutationResult.matchedCount
            )
          },
          doc
        );
        logDebug("Main-world applied synced payload successfully.", {
          matchedCount: mutationResult.matchedCount,
          syncedClassNames: mutationResult.syncedClassNames
        });
      } catch (error) {
        logError("Main-world paste handling failed. Allowing normal paste.", error);
      }
    },
    true
  );
}

if (
  typeof window !== "undefined" &&
  typeof document !== "undefined" &&
  document.currentScript instanceof HTMLScriptElement &&
  document.currentScript.src.includes("content/webflow-bridge.js")
) {
  installBridge(window, document);
  installPagePasteHandler(window, document);
}
