import type { ViewerTransportFallback } from "@rebroid/core/android/viewer-stream";

/** How long this browser skips WebRTC for this host after it could not connect. */
const unreachableTtlMs = 30 * 60_000;

// The path tells managed devices from phones, which use another UDP port.
const storageKey = () => `rebroid:webrtc-unreachable:${location.pathname}`;

/** Storage can be blocked; the viewer then tries WebRTC on every load. */
function withStorage<T>(use: (storage: Storage) => T): T | undefined {
  try {
    return use(localStorage);
  } catch {
    return undefined;
  }
}

export function rememberWebrtcUnreachable(): void {
  withStorage((storage) =>
    storage.setItem(storageKey(), String(Date.now() + unreachableTtlMs)),
  );
}

export function forgetWebrtcUnreachable(): void {
  withStorage((storage) => storage.removeItem(storageKey()));
}

export function isWebrtcUnreachable(): boolean {
  const remainingMs =
    Number(withStorage((storage) => storage.getItem(storageKey())) ?? 0) -
    Date.now();
  return remainingMs > 0 && remainingMs <= unreachableTtlMs;
}

/** Reloads the viewer page on the WebSocket path. */
export function switchToWebsocket(fallback?: ViewerTransportFallback): void {
  const url = new URL(location.href);
  url.searchParams.set("transport", "websocket");
  if (fallback) url.searchParams.set("fallback", fallback);
  location.replace(url.href);
}
