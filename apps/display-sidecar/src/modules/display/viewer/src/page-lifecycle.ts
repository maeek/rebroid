import type { PageLifecycle } from "./types.js";

/** How long a hidden page keeps streaming, so a quick tab switch does not drop the display. */
export const hiddenDemandGraceMs = 30_000;

export function createPageLifecycle(
  suspendWhenHidden: boolean,
  hiddenGraceMs = hiddenDemandGraceMs,
): PageLifecycle {
  const cleanupCallbacks = new Set<() => void>();
  const demandCallbacks = new Set<(active: boolean) => void>();
  let closing = false;
  let inPageCache = false;
  let hiddenSince: number | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  let active = !suspendWhenHidden || document.visibilityState === "visible";

  const clearHiddenTimer = () => {
    clearTimeout(hiddenTimer);
    hiddenTimer = undefined;
  };

  const visibleEnough = () => {
    if (!suspendWhenHidden || document.visibilityState === "visible") {
      hiddenSince = null;
      clearHiddenTimer();
      return true;
    }
    hiddenSince ??= Date.now();
    const remaining = hiddenSince + hiddenGraceMs - Date.now();
    if (remaining <= 0) return false;
    // Only a page that was streaming keeps streaming through the grace period.
    if (active && hiddenTimer === undefined) {
      hiddenTimer = setTimeout(() => {
        hiddenTimer = undefined;
        updateDemand();
      }, remaining);
    }
    return active;
  };

  const updateDemand = () => {
    const next = !closing && !inPageCache && visibleEnough();
    if (!next) clearHiddenTimer();
    if (next === active) return;
    active = next;
    for (const callback of demandCallbacks) callback(active);
  };

  if (suspendWhenHidden) {
    document.addEventListener("visibilitychange", updateDemand);
    window.addEventListener("pageshow", () => {
      inPageCache = false;
      updateDemand();
    });
  }

  window.addEventListener("pagehide", (event) => {
    if (closing) return;
    if (suspendWhenHidden && event.persisted) {
      inPageCache = true;
      updateDemand();
      return;
    }
    closing = true;
    clearHiddenTimer();
    for (const cleanup of cleanupCallbacks) {
      cleanup();
    }
    document.removeEventListener("visibilitychange", updateDemand);
    cleanupCallbacks.clear();
    demandCallbacks.clear();
  });

  return {
    isClosing: () => closing,
    onClose(callback) {
      cleanupCallbacks.add(callback);
      return () => cleanupCallbacks.delete(callback);
    },
    hasDemand: () => active && !closing,
    onDemandChange(callback) {
      demandCallbacks.add(callback);
      return () => demandCallbacks.delete(callback);
    },
  };
}
