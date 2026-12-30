import { isViewerDisplayFitMessage } from "@rebroid/core/android/viewer-messages";
import type { ControlChannel, PageLifecycle } from "./types.js";

/** Long enough that dragging the edge of a window does not lay Android out at each step. */
const SETTLE_MS = 200;

/**
 * Asks for an Android display of this viewer's size while the embedding page
 * wants that. The server keeps the request for as long as the control
 * connection lives, so each new connection sends it again.
 */
export function setupDisplayFit({
  controlChannel,
  lifecycle,
}: {
  controlChannel: Pick<ControlChannel, "sendState" | "onLive">;
  lifecycle: PageLifecycle;
}): void {
  // Undefined until the page says what it wants: a page without the choice changes nothing.
  let enabled: boolean | undefined;
  let timer: number | undefined;

  const send = () => {
    window.clearTimeout(timer);
    if (enabled === undefined) return;
    const { innerWidth: width, innerHeight: height } = window;
    // A hidden frame has no size.
    if (enabled && (width < 1 || height < 1)) return;
    controlChannel.sendState({
      type: "display-size",
      area: enabled
        ? { width, height, pixelRatio: window.devicePixelRatio || 1 }
        : null,
    });
  };
  const sendSoon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(send, SETTLE_MS);
  };
  const onMessage = (event: MessageEvent<unknown>) => {
    if (
      window.parent === window ||
      event.source !== window.parent ||
      event.origin !== window.location.origin ||
      !isViewerDisplayFitMessage(event.data) ||
      event.data.enabled === enabled
    )
      return;
    enabled = event.data.enabled;
    // The page changes the size of this frame together with the choice.
    sendSoon();
  };
  const onResize = () => {
    if (enabled) sendSoon();
  };

  controlChannel.onLive(send);
  window.addEventListener("message", onMessage);
  window.addEventListener("resize", onResize);
  lifecycle.onClose(() => {
    window.clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    window.removeEventListener("resize", onResize);
  });
}
