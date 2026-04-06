import {
  createBridgeResponse,
  discoverProjectClassNames,
  extractClassNamesFromSelectorText,
  extractClassNamesFromWebflowStyles,
  injectBridgeScript,
  installBridge,
  readProjectClassNamesFromAccessibleDocuments,
  readProjectClassNamesFromWebflowApi,
  readProjectClassNamesFromDom,
  readProjectClassNamesFromStylesheets
} from "./webflow-bridge";
import {
  BRIDGE_REQUEST_EVENT,
  BRIDGE_RESPONSE_EVENT,
  BRIDGE_SCRIPT_ELEMENT_ID
} from "../shared/constants";

describe("webflow-bridge", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.head.innerHTML = "";
    delete (window as Window & { webflow?: unknown }).webflow;
    delete (window as Window & { Webflow?: unknown }).Webflow;
  });

  it("extracts class names from Webflow runtime style objects", () => {
    expect(
      extractClassNamesFromWebflowStyles([
        { name: "button" },
        { name: "card" },
        "heading-large",
        { name: "button" }
      ])
    ).toEqual(["button", "card", "heading-large"]);
  });

  it("reads class names from the Webflow runtime when available", () => {
    (window as Window & {
      webflow?: { getAllStyles: () => unknown };
    }).webflow = {
      getAllStyles: () => [{ name: "button" }, { name: "card" }]
    };

    expect(readProjectClassNamesFromWebflowApi(window)).toEqual([
      "button",
      "card"
    ]);
  });

  it("ignores throwing window property access while probing for Webflow runtime APIs", () => {
    Object.defineProperty(window, "webflow", {
      configurable: true,
      get() {
        throw new DOMException(
          "Blocked a frame with origin from accessing a cross-origin frame.",
          "SecurityError"
        );
      }
    });

    expect(() => readProjectClassNamesFromWebflowApi(window)).not.toThrow();
    expect(readProjectClassNamesFromWebflowApi(window)).toBeNull();
  });

  it("extracts class names from selector text", () => {
    expect(
      extractClassNamesFromSelectorText(
        ".button.is-full-width:hover, .w-form .success-message::before"
      )
    ).toEqual(["button", "is-full-width", "w-form", "success-message"]);
  });

  it("reads class names from accessible stylesheets", () => {
    const styleElement = document.createElement("style");
    styleElement.textContent = `
      .button { color: red; }
      .success-message, .error-message { display: block; }
      @media (min-width: 768px) {
        .form-wrapper .is-full-width { width: 100%; }
      }
    `;
    document.head.appendChild(styleElement);

    expect(readProjectClassNamesFromStylesheets(document)).toEqual([
      "button",
      "error-message",
      "form-wrapper",
      "is-full-width",
      "success-message"
    ]);
  });

  it("collects and deduplicates class names from the DOM and stylesheets", () => {
    const styleElement = document.createElement("style");
    styleElement.textContent = `.success-message { display: block; }`;
    document.head.appendChild(styleElement);
    document.body.innerHTML = `
      <div class="button card"></div>
      <span class="card heading-large"></span>
    `;

    expect(readProjectClassNamesFromDom(document)).toEqual([
      "button",
      "card",
      "heading-large",
      "success-message"
    ]);
  });

  it("reads classes from shadow-root content", () => {
    const host = document.createElement("div");
    const shadowRoot = host.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = `<div class="success-message is-full-width"></div>`;
    document.body.appendChild(host);

    expect(readProjectClassNamesFromDom(document)).toEqual([
      "is-full-width",
      "success-message"
    ]);
  });

  it("creates a bridge response payload from the DOM", () => {
    document.body.innerHTML = `<div class="button"></div>`;

    expect(createBridgeResponse(window, document)).toEqual({
      type: BRIDGE_RESPONSE_EVENT,
      classNames: ["button"],
      source: "dom"
    });
  });

  it("merges Webflow runtime API classes with DOM-discovered classes", () => {
    (window as Window & {
      Webflow?: { getAllStyles: () => unknown };
    }).Webflow = {
      getAllStyles: () => [{ name: "button" }]
    };
    document.body.innerHTML = `<div class="dom-class"></div>`;

    expect(createBridgeResponse(window, document)).toEqual({
      type: BRIDGE_RESPONSE_EVENT,
      classNames: ["button", "dom-class"],
      source: "combined"
    });
  });

  it("collects classes from all accessible same-origin documents", () => {
    document.body.innerHTML = `<div class="button"></div>`;

    expect(readProjectClassNamesFromAccessibleDocuments(window)).toEqual([
      "button"
    ]);
  });

  it("responds to bridge requests with the discovered class list", () => {
    document.body.innerHTML = `<div class="button"></div>`;
    installBridge(window, document);

    const responseHandler = jest.fn();
    window.addEventListener(BRIDGE_RESPONSE_EVENT, responseHandler);

    window.dispatchEvent(
      new CustomEvent(BRIDGE_REQUEST_EVENT, {
        detail: { type: BRIDGE_REQUEST_EVENT }
      })
    );

    expect(responseHandler).toHaveBeenCalledTimes(1);

    const responseEvent = responseHandler.mock.calls[0][0] as CustomEvent;
    expect(responseEvent.detail).toEqual({
      type: BRIDGE_RESPONSE_EVENT,
      classNames: ["button"],
      source: "dom"
    });
  });

  it("injects the bridge script only once", () => {
    const runtime = {
      getURL: jest.fn((path: string) => `chrome-extension://test/${path}`)
    };

    expect(injectBridgeScript(document, runtime)).toBe(true);
    expect(injectBridgeScript(document, runtime)).toBe(false);

    const bridgeScript = document.getElementById(
      BRIDGE_SCRIPT_ELEMENT_ID
    ) as HTMLScriptElement;
    expect(bridgeScript.src).toContain("content/webflow-bridge.js");
  });

  it("falls back to DOM discovery when bridge responses time out", async () => {
    document.body.innerHTML = `<div class="button"></div>`;

    await expect(
      discoverProjectClassNames(window, document, {
        getURL: () => "chrome-extension://test/content/webflow-bridge.js"
      })
    ).resolves.toEqual({
      type: BRIDGE_RESPONSE_EVENT,
      classNames: ["button"],
      source: "dom"
    });
  });
});
