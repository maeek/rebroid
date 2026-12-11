import {
  sameSize,
  setupWheelInput,
  targetPoint,
  type TouchInputOptions,
} from "./touch-input.js";
import type { TouchPoint } from "./types.js";

type VideoSize = { width: number; height: number };
type Press = {
  pointerId: number;
  contactId: number;
  size: VideoSize;
  point: TouchPoint;
  actionButton: number;
  moved: boolean;
};

// Browser button numbers mapped to the Android button mask scrcpy expects.
const androidButtons: Record<number, number> = { 0: 1, 1: 4, 2: 2 };
let nextContact = 0;

/**
 * Forwards a real mouse for desktop displays such as Samsung DeX: hover,
 * primary, secondary and middle buttons, and the wheel. One button press is
 * tracked at a time; touch and pen input act as the primary button.
 */
export function setupMouseInput({
  target,
  getVideoSize,
  controlChannel,
  lifecycle,
  presentation,
}: TouchInputOptions): void {
  let press: Press | null = null;
  let hover: (TouchPoint & VideoSize) | null = null;
  let frame = 0;
  const acceptsInput = () =>
    lifecycle.hasDemand() &&
    !presentation?.isCompact() &&
    !target.classList.contains("hidden");
  const clearScroll = setupWheelInput(
    target,
    getVideoSize,
    controlChannel,
    () => acceptsInput() && !press,
  );

  const send = (current: Press, eventType: "down" | "move" | "up" | "cancel") =>
    controlChannel.send(
      {
        type: "touch",
        action: "pointer",
        pointerType: "mouse",
        eventType,
        pointerId: current.contactId,
        ...current.point,
        videoWidth: current.size.width,
        videoHeight: current.size.height,
        buttons: eventType === "up" ? 0 : current.actionButton,
        actionButton: current.actionButton,
      },
      "touch",
    );

  const finish = (phase: "up" | "cancel") => {
    const current = press;
    if (!current) return;
    press = null;
    void send(current, phase).catch(() => {
      // Input is dropped while the viewer is inactive or the control queue is full.
    });
    if (target.hasPointerCapture(current.pointerId))
      target.releasePointerCapture(current.pointerId);
  };

  const cancelInput = () => {
    clearScroll();
    hover = null;
    finish("cancel");
  };
  lifecycle.onDemandChange((active) => {
    if (!active) cancelInput();
  });
  const stopWatchingPresentation = presentation?.onChange((compact) => {
    if (compact) cancelInput();
  });
  window.addEventListener("blur", cancelInput);
  lifecycle.onClose(() => {
    cancelInput();
    if (frame) window.cancelAnimationFrame(frame);
    stopWatchingPresentation?.();
    window.removeEventListener("blur", cancelInput);
  });
  target.addEventListener("contextmenu", (event) => event.preventDefault());

  const flush = () => {
    frame = 0;
    if (!acceptsInput()) {
      cancelInput();
      return;
    }
    if (press) {
      if (!press.moved) return;
      if (!sameSize(press.size, getVideoSize())) {
        cancelInput();
        return;
      }
      press.moved = false;
      void send(press, "move").catch(() => {
        // Input is dropped while the viewer is inactive or the control queue is full.
      });
      return;
    }
    const point = hover;
    hover = null;
    if (!point || !sameSize(point, getVideoSize())) return;
    controlChannel.sendHover?.({
      pointerId: 0,
      x: point.x,
      y: point.y,
      videoWidth: point.width,
      videoHeight: point.height,
    });
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(flush);
  };

  target.addEventListener("pointerdown", (event) => {
    const actionButton = androidButtons[event.button];
    if (
      press ||
      actionButton === undefined ||
      !acceptsInput() ||
      !controlChannel.canSendLiveInput()
    )
      return;
    const size = getVideoSize();
    const point = targetPoint(target, size, event);
    if (!point) return;
    event.preventDefault();
    hover = null;
    const current: Press = {
      pointerId: event.pointerId,
      contactId: nextContact++ * 2,
      size,
      point,
      actionButton,
      moved: false,
    };
    press = current;
    target.setPointerCapture(event.pointerId);
    void send(current, "down").catch(() => {
      if (press === current) cancelInput();
    });
  });

  target.addEventListener("pointermove", (event) => {
    if (!acceptsInput()) return;
    if (press) {
      if (event.pointerId !== press.pointerId) return;
      event.preventDefault();
      const point = targetPoint(target, press.size, event, true);
      if (!point) return;
      if (point.x === press.point.x && point.y === press.point.y) return;
      press.point = point;
      press.moved = true;
      schedule();
      return;
    }
    if (event.pointerType !== "mouse") return;
    const size = getVideoSize();
    const point = targetPoint(target, size, event);
    if (!point) return;
    hover = { ...point, ...size };
    schedule();
  });

  target.addEventListener("pointerup", (event) => {
    if (!press || event.pointerId !== press.pointerId) return;
    event.preventDefault();
    if (!sameSize(press.size, getVideoSize())) {
      cancelInput();
      return;
    }
    const point = targetPoint(target, press.size, event, true);
    if (point) press.point = point;
    finish("up");
  });

  const onPointerLost = (event: PointerEvent) => {
    if (press?.pointerId === event.pointerId) cancelInput();
  };
  target.addEventListener("pointercancel", onPointerLost);
  target.addEventListener("lostpointercapture", onPointerLost);
}
