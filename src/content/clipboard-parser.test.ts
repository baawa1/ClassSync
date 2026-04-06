import {
  createExactClassNameSet,
  extractIncomingClassNames,
  hasClipboardFormat,
  inspectClipboardData,
  isWebflowClipboardPayload,
  parseJsonSafely,
  removeMatchingStyleDefinitions,
  readClipboardJsonText,
  serializeClipboardPayload,
  type ClipboardDataLike
} from "./clipboard-parser";

function createClipboardData(
  types: string[],
  values: Record<string, string>
): ClipboardDataLike {
  return {
    types,
    getData: (format: string) => values[format] ?? ""
  };
}

describe("clipboard-parser", () => {
  it("detects the application/json clipboard format", () => {
    const clipboardData = createClipboardData(["text/plain", "application/json"], {
      "application/json":
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    });

    expect(hasClipboardFormat(clipboardData, "application/json")).toBe(true);
    expect(hasClipboardFormat(clipboardData, "text/html")).toBe(false);
  });

  it("reads the raw json payload only when application/json is present", () => {
    const clipboardData = createClipboardData(["application/json"], {
      "application/json":
        '  {"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}  '
    });

    expect(readClipboardJsonText(clipboardData)).toBe(
      '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    );
    expect(
      readClipboardJsonText(
        createClipboardData(["text/plain"], {
          "application/json":
            '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
        })
      )
    ).toBeNull();
  });

  it("parses valid json and safely rejects malformed json", () => {
    expect(parseJsonSafely('{"ok":true}')).toEqual({ ok: true });
    expect(parseJsonSafely("{")).toBeNull();
  });

  it("recognizes the supported Webflow clipboard payload shape", () => {
    expect(
      isWebflowClipboardPayload({
        type: "@webflow/XscpData",
        payload: {
          nodes: [{}],
          styles: [{ name: "button" }]
        }
      })
    ).toBe(true);

    expect(
      isWebflowClipboardPayload({
        type: "@webflow/XscpData",
        payload: {
          nodes: [{}],
          styles: [{ id: "missing-name" }]
        }
      })
    ).toBe(false);
  });

  it("extracts incoming class names in first-seen order without duplicates", () => {
    expect(
      extractIncomingClassNames({
        type: "@webflow/XscpData",
        payload: {
          nodes: [],
          styles: [{ name: "button" }, { name: "card" }, { name: "button" }]
        }
      })
    ).toEqual(["button", "card"]);
  });

  it("classifies non-webflow clipboard content as pass-through", () => {
    const clipboardData = createClipboardData(["text/plain"], {
      "text/plain": "hello"
    });

    expect(inspectClipboardData(clipboardData)).toEqual({
      outcome: "non-webflow"
    });
  });

  it("classifies malformed json as invalid-json", () => {
    const clipboardData = createClipboardData(["application/json"], {
      "application/json": "{"
    });

    expect(inspectClipboardData(clipboardData)).toEqual({
      outcome: "invalid-json"
    });
  });

  it("classifies unsupported payload shapes as unsupported-payload", () => {
    const clipboardData = createClipboardData(["application/json"], {
      "application/json": '{"styles":[{"name":"button"}]}'
    });

    expect(inspectClipboardData(clipboardData)).toEqual({
      outcome: "unsupported-payload"
    });
  });

  it("returns parsed Webflow payload data for valid clipboard json", () => {
    const clipboardData = createClipboardData(["application/json"], {
      "application/json":
        '{"type":"@webflow/XscpData","payload":{"nodes":[{"id":"node-1"}],"styles":[{"name":"button"},{"name":"card"},{"name":"button"}]}}'
    });

    expect(inspectClipboardData(clipboardData)).toEqual({
      outcome: "valid-webflow-payload",
      rawPayload:
        '{"type":"@webflow/XscpData","payload":{"nodes":[{"id":"node-1"}],"styles":[{"name":"button"},{"name":"card"},{"name":"button"}]}}',
      payload: {
        type: "@webflow/XscpData",
        payload: {
          nodes: [{ id: "node-1" }],
          styles: [{ name: "button" }, { name: "card" }, { name: "button" }]
        }
      },
      incomingClassNames: ["button", "card"],
      incomingStyleDefinitions: [
        { name: "button" },
        { name: "card" },
        { name: "button" }
      ]
    });
  });

  it("creates an exact-match class name set without fuzzy normalization", () => {
    expect(createExactClassNameSet(["button", "button", "", "Button"])).toEqual(
      new Set(["button", "Button"])
    );
  });

  it("removes only exactly matching incoming style definitions", () => {
    expect(
      removeMatchingStyleDefinitions(
        {
          type: "@webflow/XscpData",
          payload: {
            nodes: [{ id: "node-1" }],
            styles: [
              { name: "button" },
              { name: "Button" },
              { name: "card" },
              { name: "button" }
            ]
          }
        },
        new Set(["button", "card"])
      )
    ).toEqual({
      payload: {
        type: "@webflow/XscpData",
        payload: {
          nodes: [{ id: "node-1" }],
          styles: [{ name: "Button" }]
        }
      },
      syncedClassNames: ["button", "card"],
      matchedCount: 2,
      payloadModified: true,
      serializedPayload:
        '{"type":"@webflow/XscpData","payload":{"nodes":[{"id":"node-1"}],"styles":[{"name":"Button"}]}}'
    });
  });

  it("preserves the payload when no class names match", () => {
    expect(
      removeMatchingStyleDefinitions(
        {
          type: "@webflow/XscpData",
          payload: {
            nodes: [],
            styles: [{ name: "button" }]
          }
        },
        new Set(["card"])
      )
    ).toEqual({
      payload: {
        type: "@webflow/XscpData",
        payload: {
          nodes: [],
          styles: [{ name: "button" }]
        }
      },
      syncedClassNames: [],
      matchedCount: 0,
      payloadModified: false,
      serializedPayload:
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
    });
  });

  it("serializes clipboard payloads back to json", () => {
    expect(
      serializeClipboardPayload({
        type: "@webflow/XscpData",
        payload: {
          nodes: [],
          styles: [{ name: "button" }]
        }
      })
    ).toBe(
      '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[{"name":"button"}]}}'
    );
  });
});
