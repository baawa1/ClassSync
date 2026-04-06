const LOG_PREFIX = "[Webflow Class Sync]";

export function logDebug(message: string, details?: unknown): void {
  if (typeof console === "undefined") {
    return;
  }

  if (typeof details === "undefined") {
    console.debug(LOG_PREFIX, message);
    return;
  }

  console.debug(LOG_PREFIX, message, details);
}

export function logWarn(message: string, details?: unknown): void {
  if (typeof console === "undefined") {
    return;
  }

  if (typeof details === "undefined") {
    console.warn(LOG_PREFIX, message);
    return;
  }

  console.warn(LOG_PREFIX, message, details);
}

export function logError(message: string, details?: unknown): void {
  if (typeof console === "undefined") {
    return;
  }

  if (typeof details === "undefined") {
    console.error(LOG_PREFIX, message);
    return;
  }

  console.error(LOG_PREFIX, message, details);
}
