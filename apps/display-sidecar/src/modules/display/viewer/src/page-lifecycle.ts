import type { PageLifecycle } from "./types.js";

/** How long a hidden page keeps streaming, so a quick tab switch does not drop the display. */
const defaultHiddenGraceMs = 30_000;

type PageLifecycleOptions = {
  /** Stop streaming while the page is hidden; virtual displays keep running. */
  suspendWhenHidden: boolean;
  hiddenGraceMs?: number;
};

export function createPageLifecycle({
  suspendWhenHidden,
  hiddenGraceMs = defaultHiddenGraceMs,
}: PageLifecycleOptions): PageLifecycle {
  const cleanupCallbacks = new Set<() => void>();
  const demandCallbacks = new Set<(active: boolean) => void>();
  const isVisible = () => document.visibilityState === "visible";
  let closing = false;
  let inPageCache = false;
  // A page opened in the background has no grace period: it starts streaming once shown.
  let graceExpired = suspendWhenHidden && !isVisible();
  let graceTimer: ReturnType<typeof setTimeout> | undefined;

  const computeDemand = () =>
    !closing &&
    !inPageCache &&
    (!suspendWhenHidden || isVisible() || !graceExpired);
  let active = computeDemand();

  const updateDemand = () => {
    const next = computeDemand();
    if (next === active) return;
    active = next;
    for (const callback of demandCallbacks) callback(active);
  };

  const cancelGrace = () => {
    clearTimeout(graceTimer);
    graceTimer = undefined;
  };

  const expireGrace = () => {
    cancelGrace();
    graceExpired = true;
    updateDemand();
  };

  const onVisibilityChange = () => {
    if (isVisible()) {
      cancelGrace();
      graceExpired = false;
      updateDemand();
    } else if (!active || hiddenGraceMs <= 0) {
      expireGrace();
    } else {
      graceTimer ??= setTimeout(expireGrace, hiddenGraceMs);
    }
  };

  if (suspendWhenHidden) {
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", () => {
      inPageCache = false;
      onVisibilityChange();
    });
  }

  window.addEventListener("pagehide", (event) => {
    if (closing) return;
    cancelGrace();
    if (suspendWhenHidden && event.persisted) {
      inPageCache = true;
      updateDemand();
      return;
    }
    closing = true;
    for (const cleanup of cleanupCallbacks) {
      cleanup();
    }
    document.removeEventListener("visibilitychange", onVisibilityChange);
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
