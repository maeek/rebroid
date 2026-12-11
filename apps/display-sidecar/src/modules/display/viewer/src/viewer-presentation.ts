import type { PageLifecycle } from "./types.js";
import {
  isViewerPresentationMessage,
  viewerMessageType,
} from "@rebroid/core/android/viewer-messages";

export function createViewerPresentation(lifecycle: PageLifecycle) {
  let compact =
    window.frameElement?.hasAttribute("data-viewer-compact") === true;
  let minimizeShortcutEnabled = false;
  const listeners = new Set<(compact: boolean) => void>();

  const onMessage = (event: MessageEvent<unknown>) => {
    if (
      window.parent === window ||
      event.source !== window.parent ||
      event.origin !== window.location.origin ||
      !isViewerPresentationMessage(event.data)
    )
      return;

    const message = event.data;
    minimizeShortcutEnabled = message.minimizeShortcutEnabled;
    if (compact === message.compact) return;
    compact = message.compact;
    for (const listener of listeners) listener(compact);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (
      !minimizeShortcutEnabled ||
      compact ||
      !lifecycle.hasDemand() ||
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.key.toLowerCase() !== "i"
    )
      return;

    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest("input, textarea, select, [role=textbox]"))
    )
      return;

    event.preventDefault();
    window.parent.postMessage(
      { type: viewerMessageType.minimizeShortcut },
      window.location.origin,
    );
  };

  const onPointerDown = () => {
    if (compact || window.parent === window || !lifecycle.hasDemand()) return;
    window.parent.postMessage(
      { type: viewerMessageType.activateDisplay },
      window.location.origin,
    );
  };

  window.addEventListener("message", onMessage);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerdown", onPointerDown, true);
  lifecycle.onClose(() => {
    window.removeEventListener("message", onMessage);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("pointerdown", onPointerDown, true);
    listeners.clear();
  });

  return {
    isCompact: () => compact,
    onChange(listener: (compact: boolean) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type ViewerPresentation = ReturnType<typeof createViewerPresentation>;
