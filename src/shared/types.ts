import type {
  BRIDGE_REQUEST_EVENT,
  BRIDGE_RESPONSE_EVENT
} from "./constants";

export interface ExtensionSettings {
  syncEnabled: boolean;
}

export interface WebflowStyleDefinition {
  name: string;
  [key: string]: unknown;
}

export interface WebflowClipboardPayloadData {
  nodes: unknown[];
  styles: WebflowStyleDefinition[];
  [key: string]: unknown;
}

export interface WebflowClipboardPayload {
  type: "@webflow/XscpData";
  payload: WebflowClipboardPayloadData;
  [key: string]: unknown;
}

export interface SyncResult {
  syncedClassNames: string[];
  matchedCount: number;
  payloadModified: boolean;
  serializedPayload?: string;
}

export type ToastVariant = "sync" | "success" | "error";

export interface ToastNotification {
  message: string;
  variant: ToastVariant;
}

export interface BridgeRequestMessage {
  type: typeof BRIDGE_REQUEST_EVENT;
}

export type BridgeResponseSource = "dom" | "webflow-api" | "combined";

export interface BridgeResponseMessage {
  type: typeof BRIDGE_RESPONSE_EVENT;
  classNames: string[];
  source: BridgeResponseSource;
}
