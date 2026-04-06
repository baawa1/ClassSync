import {
  applyModifiedPayloadToPasteEvent,
  canApplyModifiedPayloadToPasteEvent
} from "./paste-executor";

describe("paste-executor", () => {
  it("detects when a paste event exposes clipboard data at all", () => {
    expect(
      canApplyModifiedPayloadToPasteEvent({
        clipboardData: {
          getData: () => "",
          setData: jest.fn()
        }
      })
    ).toBe(true);

    expect(
      canApplyModifiedPayloadToPasteEvent({
        clipboardData: {
          getData: () => ""
        }
      })
    ).toBe(true);

    expect(
      canApplyModifiedPayloadToPasteEvent({
        clipboardData: null
      })
    ).toBe(false);
  });

  it("applies the modified payload through event clipboard data when supported", () => {
    const clearData = jest.fn();
    const setData = jest.fn();
    const clipboardData = {
      getData: (format: string) => (format === "text/plain" ? "hello" : ""),
      clearData,
      setData
    };

    expect(
      applyModifiedPayloadToPasteEvent(
        {
          clipboardData
        },
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
      )
    ).toEqual({
      status: "applied",
      method: "event-clipboard"
    });

    expect(clipboardData.getData("application/json")).toBe(
      '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    );
    expect(clearData).toHaveBeenCalledWith("application/json");
    expect(setData).toHaveBeenCalledWith(
      "application/json",
      '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    );
  });

  it("applies the modified payload by patching getData when setData is unavailable", () => {
    const clipboardData = {
      getData: (format: string) => (format === "text/plain" ? "hello" : "")
    };

    expect(
      applyModifiedPayloadToPasteEvent(
        {
          clipboardData
        },
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
      )
    ).toEqual({
      status: "applied",
      method: "event-clipboard"
    });

    expect(clipboardData.getData("application/json")).toBe(
      '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
    );
    expect(clipboardData.getData("text/plain")).toBe("hello");
  });

  it("skips mutation when there is no clipboard data on the event", () => {
    expect(
      applyModifiedPayloadToPasteEvent(
        {
          clipboardData: null
        },
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
      )
    ).toEqual({
      status: "skipped",
      method: "none"
    });
  });

  it("fails safely when clipboard mutation throws", () => {
    expect(
      applyModifiedPayloadToPasteEvent(
        {
          clipboardData: {
            getData: () => "",
            clearData: () => {
              throw new Error("blocked");
            },
            setData: () => {
              throw new Error("blocked");
            }
          }
        },
        '{"type":"@webflow/XscpData","payload":{"nodes":[],"styles":[]}}'
      )
    ).toEqual({
      status: "applied",
      method: "event-clipboard"
    });
  });
});
