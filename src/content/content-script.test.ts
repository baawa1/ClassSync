import {
  bootstrapContentScript,
  createToastNotificationForPasteResult,
  handlePasteEvent,
  inspectPasteEvent,
  isWebflowDesignerLocation
} from "./content-script";
import { inspectClipboardData } from "./clipboard-parser";
import {
  BRIDGE_RESPONSE_EVENT,
  CONTENT_SCRIPT_READY_ATTRIBUTE,
  SYNC_ENABLED_ATTRIBUTE
} from "../shared/constants";

function createBridgeResponse(
  classNames: string[] = [],
  source: "dom" | "webflow-api" | "combined" = "dom"
) {
  return {
    type: BRIDGE_RESPONSE_EVENT,
    classNames,
    source
  } as const;
}

function createNoopDependencies() {
  return {
    discoverProjectClassNames: jest.fn(async () => createBridgeResponse()),
    createExactClassNameSet: jest.fn(() => new Set<string>()),
    removeMatchingStyleDefinitions: jest.fn(() => ({
      payload: {
        type: "@webflow/XscpData" as const,
        payload: { nodes: [], styles: [] }
      },
      syncedClassNames: [],
      matchedCount: 0,
      payloadModified: false,
      serializedPayload: '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    })),
    applyModifiedPayloadToPasteEvent: jest.fn(() => ({
      status: "skipped" as const,
      method: "none" as const
    })),
    showToast: jest.fn()
  };
}

function createLocation(hostname: string) {
  return {
    hostname,
    href: `https://${hostname}/`
  };
}

describe("content-script", () => {
  afterEach(() => {
    document.documentElement.removeAttribute(CONTENT_SCRIPT_READY_ATTRIBUTE);
    jest.restoreAllMocks();
  });

  it("detects supported Webflow Designer subdomains", () => {
    expect(
      isWebflowDesignerLocation(createLocation("ruh-care.design.webflow.com"))
    ).toBe(true);
    expect(
      isWebflowDesignerLocation({
        hostname: "blocks-framework-511178.design.webflow.com",
        href: "https://blocks-framework-511178.design.webflow.com/"
      })
    ).toBe(true);
    expect(
      isWebflowDesignerLocation(createLocation("mnv-monoova.design.webflow.com"))
    ).toBe(true);
    expect(isWebflowDesignerLocation(createLocation("webflow.com"))).toBe(false);
    expect(isWebflowDesignerLocation(createLocation("design.webflow.com"))).toBe(false);
  });

  it("marks the page ready and sync-enabled on the Designer host", async () => {
    expect(
      await bootstrapContentScript(
        document,
        createLocation("ruh-care.design.webflow.com"),
        {
          readSyncEnabled: jest.fn(async () => true),
          inspectClipboardData: jest.fn(() => ({ outcome: "non-webflow" })),
          ...createNoopDependencies()
        }
      )
    ).toBe("ready");

    expect(
      document.documentElement.getAttribute(CONTENT_SCRIPT_READY_ATTRIBUTE)
    ).toBe("ready");
    expect(document.documentElement.getAttribute(SYNC_ENABLED_ATTRIBUTE)).toBe(
      "true"
    );
  });

  it("inspects valid Webflow clipboard data without preventing the paste", () => {
    const preventDefault = jest.fn();

    const result = inspectPasteEvent(
      {
        clipboardData: {
          types: ["application/json"],
          getData: () =>
            '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
        },
        preventDefault
      },
      inspectClipboardData
    );

    expect(result).toEqual({
      outcome: "valid-webflow-payload",
      rawPayload:
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}',
      payload: {
        type: "@webflow/XscpData",
        payload: {
          nodes: [],
          styles: [{ name: "button" }]
        }
      },
      incomingClassNames: ["button"],
      incomingStyleDefinitions: [{ name: "button" }]
    });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("treats malformed json as pass-through-safe inspection", () => {
    expect(
      inspectPasteEvent({
        clipboardData: {
          types: ["application/json"],
          getData: () => "{"
        },
        preventDefault: jest.fn()
      })
    ).toEqual({
      outcome: "invalid-json"
    });
  });

  it("does not register the paste listener when sync is disabled", async () => {
    expect(
      await bootstrapContentScript(
        document,
        createLocation("ruh-care.design.webflow.com"),
        {
          readSyncEnabled: jest.fn(async () => false),
          inspectClipboardData: jest.fn(() => ({ outcome: "non-webflow" })),
          ...createNoopDependencies()
        }
      )
    ).toBe("disabled");
    expect(
      document.documentElement.getAttribute(CONTENT_SCRIPT_READY_ATTRIBUTE)
    ).toBe("disabled");
    expect(document.documentElement.getAttribute(SYNC_ENABLED_ATTRIBUTE)).toBe(
      "false"
    );
  });

  it("skips initialization on unrelated hosts", async () => {
    const readSyncEnabled = jest.fn(async () => true);

    expect(
      await bootstrapContentScript(document, createLocation("example.com"), {
        readSyncEnabled,
        inspectClipboardData: jest.fn(() => ({ outcome: "non-webflow" })),
        ...createNoopDependencies()
      })
    ).toBe("skipped");
    expect(readSyncEnabled).not.toHaveBeenCalled();
  });

  it("reads the persisted setting before enabling page-context sync", async () => {
    const readSyncEnabled = jest.fn(async () => true);
    const inspectClipboardData = jest.fn(
      () => ({ outcome: "non-webflow" as const })
    );

    await bootstrapContentScript(
      document,
      createLocation("ruh-care.design.webflow.com"),
      {
        readSyncEnabled,
        inspectClipboardData,
        ...createNoopDependencies()
      }
    );

    expect(readSyncEnabled).toHaveBeenCalledTimes(1);
    expect(document.documentElement.getAttribute(SYNC_ENABLED_ATTRIBUTE)).toBe(
      "true"
    );
    expect(inspectClipboardData).not.toHaveBeenCalled();
  });

  it("creates a sync toast notification for successful class sync", () => {
    expect(
      createToastNotificationForPasteResult({
        outcome: "synced",
        syncedClassNames: ["button", "card"],
        matchedCount: 2
      })
    ).toEqual({
      variant: "sync",
      message: "Synced 2 classes: button, card"
    });
  });

  it("creates a success toast notification for valid no-match pastes", () => {
    expect(
      createToastNotificationForPasteResult({
        outcome: "no-match",
        syncedClassNames: [],
        matchedCount: 0
      })
    ).toEqual({
      variant: "success",
      message: "Paste completed successfully."
    });
  });

  it("suppresses toasts for pass-through and mutation fallback outcomes", () => {
    expect(
      createToastNotificationForPasteResult({
        outcome: "pass-through",
        reason: "non-webflow"
      })
    ).toBeNull();
    expect(
      createToastNotificationForPasteResult({
        outcome: "mutation-skipped",
        syncedClassNames: ["button"],
        matchedCount: 1
      })
    ).toBeNull();
    expect(
      createToastNotificationForPasteResult({
        outcome: "mutation-failed",
        syncedClassNames: ["button"],
        matchedCount: 1
      })
    ).toBeNull();
  });

  it("syncs only exact class matches when mutation can be applied", async () => {
    await expect(
      handlePasteEvent(
        {
          clipboardData: {
            types: ["application/json"],
            getData: () =>
              '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"},{"name":"card"},{"name":"Button"}]}}',
            setData: jest.fn()
          },
          preventDefault: jest.fn()
        },
        {
          inspectClipboardData,
          discoverProjectClassNames: jest.fn(async () =>
            createBridgeResponse(["button", "card"], "dom")
          ),
          createExactClassNameSet: jest.requireActual("./clipboard-parser")
            .createExactClassNameSet,
          removeMatchingStyleDefinitions: jest.requireActual("./clipboard-parser")
            .removeMatchingStyleDefinitions,
          applyModifiedPayloadToPasteEvent: jest.requireActual("./paste-executor")
            .applyModifiedPayloadToPasteEvent
        }
      )
    ).resolves.toEqual({
      outcome: "synced",
      syncedClassNames: ["button", "card"],
      matchedCount: 2,
      bridgeSource: "dom"
    });
  });

  it("falls back to normal paste when class discovery fails", async () => {
    await expect(
      handlePasteEvent(
        {
          clipboardData: {
            types: ["application/json"],
            getData: () =>
              '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
          },
          preventDefault: jest.fn()
        },
        {
          inspectClipboardData,
          discoverProjectClassNames: jest.fn(async () => {
            throw new Error("bridge failed");
          }),
          createExactClassNameSet: jest.fn(() => new Set()),
          removeMatchingStyleDefinitions: jest.fn(() => ({
            payload: {
              type: "@webflow/XscpData" as const,
              payload: { nodes: [], styles: [] }
            },
            syncedClassNames: [],
            matchedCount: 0,
            payloadModified: false,
            serializedPayload:
              '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
          })),
          applyModifiedPayloadToPasteEvent: jest.fn(() => ({
            status: "skipped",
            method: "none"
          }))
        }
      )
    ).resolves.toEqual({
      outcome: "pass-through",
      reason: "class-discovery-failed"
    });
  });

  it("returns no-match when the payload is valid but no classes overlap", async () => {
    await expect(
      handlePasteEvent(
        {
          clipboardData: {
            types: ["application/json"],
            getData: () =>
              '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
          },
          preventDefault: jest.fn()
        },
        {
          inspectClipboardData,
          discoverProjectClassNames: jest.fn(async () =>
            createBridgeResponse(["card"], "webflow-api")
          ),
          createExactClassNameSet: jest.requireActual("./clipboard-parser")
            .createExactClassNameSet,
          removeMatchingStyleDefinitions: jest.requireActual("./clipboard-parser")
            .removeMatchingStyleDefinitions,
          applyModifiedPayloadToPasteEvent: jest.fn(() => ({
            status: "applied",
            method: "event-clipboard"
          }))
        }
      )
    ).resolves.toEqual({
      outcome: "no-match",
      syncedClassNames: [],
      matchedCount: 0,
      bridgeSource: "webflow-api"
    });
  });

  it("treats getData patching as a successful sync path when setData is unavailable", async () => {
    await expect(
      handlePasteEvent(
        {
          clipboardData: {
            types: ["application/json"],
            getData: () =>
              '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
          },
          preventDefault: jest.fn()
        },
        {
          inspectClipboardData,
          discoverProjectClassNames: jest.fn(async () =>
            createBridgeResponse(["button"], "dom")
          ),
          createExactClassNameSet: jest.requireActual("./clipboard-parser")
            .createExactClassNameSet,
          removeMatchingStyleDefinitions: jest.requireActual("./clipboard-parser")
            .removeMatchingStyleDefinitions,
          applyModifiedPayloadToPasteEvent: jest.requireActual("./paste-executor")
            .applyModifiedPayloadToPasteEvent
        }
      )
    ).resolves.toEqual({
      outcome: "synced",
      syncedClassNames: ["button"],
      matchedCount: 1,
      bridgeSource: "dom"
    });
  });
});
