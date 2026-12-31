import {
  dispatchDiscreteControl,
  selectLiveControlChannel,
  type LiveControlChannel,
} from "./control-transport.js";
import {
  decodeControlReply,
  decodeParentControlMessage,
  isControlRecord,
} from "./control-messages.js";
import type { ControlChannel, JsonRecord, PageLifecycle } from "./types.js";
import type { ViewerPresentation } from "./viewer-presentation.js";
import { displayRequestPath } from "./config.js";
import {
  viewerMessageType,
  type ViewerControlResultMessage,
  type ViewerRecordedInputMessage,
} from "@rebroid/core/android/viewer-messages";
import {
  createRecordedGestureTracker,
  type RecordedViewerInput,
} from "@rebroid/core/android/viewer-input-recording";
import { viewerCommands } from "@rebroid/core/android/viewer-control";

type ControlChannelOptions = {
  sessionId: string | null;
  lifecycle: PageLifecycle;
  presentation?: ViewerPresentation;
  onMessage?: (message: JsonRecord) => void;
};

type ParentControlMessage = NonNullable<
  ReturnType<typeof decodeParentControlMessage>
>;
type ParentActionMessage = Extract<ParentControlMessage, { kind: "action" }>;
type ParentKeyboardMessage = Extract<
  ParentControlMessage,
  { kind: "keyboard" }
>;
type ActivePointer = { payload: JsonRecord; channel: LiveControlChannel };

const connectionWaitMs = 1_000;
const responseWaitMs = 6_000;
const maxInFlight = 32;
const maxBufferedLiveBytes = 16_384;

function isChannelOpen(channel: LiveControlChannel): boolean {
  return channel.readyState === "open" || channel.readyState === WebSocket.OPEN;
}

class ViewerControlChannel {
  private keyboardCaptureEnabled = false;
  // While the page records workflow steps, forwarded input is reported back to it.
  private recordingInput = false;
  private readonly recordedGestures = createRecordedGestureTracker((input) =>
    this.reportRecordedInput(input),
  );
  private readonly pressedKeys = new Set<string>();
  private controlWs: WebSocket | null = null;
  private authorizedControlWs: WebSocket | null = null;
  private canControlWs = false;
  private canControlRtc = false;
  private controlWsReady: Promise<boolean> | null = null;
  private reliableDataChannel: RTCDataChannel | null = null;
  private movementDataChannel: RTCDataChannel | null = null;
  private controlRequestSeq = 0;
  private readonly pending = new Map<string, (error?: Error) => void>();
  private inFlight = 0;
  private demand = new AbortController();
  private readonly liveListeners = new Set<() => void>();
  private connectRequested = false;
  private readonly activePointers = new Map<number, ActivePointer>();
  private readonly sessionId: string | null;
  private readonly lifecycle: PageLifecycle;
  private readonly presentation: ViewerPresentation | undefined;
  private readonly onMessage: ((message: JsonRecord) => void) | undefined;

  constructor({
    sessionId,
    lifecycle,
    presentation,
    onMessage,
  }: ControlChannelOptions) {
    this.sessionId = sessionId;
    this.lifecycle = lifecycle;
    this.presentation = presentation;
    this.onMessage = onMessage;
    lifecycle.onDemandChange((active) => {
      if (!active) {
        this.disconnect("Viewer suspended");
        return;
      }
      this.demand = new AbortController();
      if (this.connectRequested) this.connectControlWs();
    });
    lifecycle.onClose(() => this.disconnect("The viewer closed."));
    window.addEventListener("message", (event: MessageEvent<unknown>) =>
      this.receiveParentMessage(event),
    );
  }

  private nextRequestId(): string {
    return String(++this.controlRequestSeq);
  }

  private liveChannel(): LiveControlChannel | null {
    return selectLiveControlChannel(
      this.canControlRtc ? this.reliableDataChannel : null,
      this.canControlWs ? this.authorizedControlWs : null,
    );
  }

  canSendLiveInput(): boolean {
    if (!this.lifecycle.hasDemand()) return false;
    if (this.liveChannel()) return true;
    if (this.connectRequested && !this.authorizedControlWs)
      this.connectControlWs();
    return false;
  }

  private readReply(
    data: unknown,
    onReady?: (canControl: boolean) => void,
    acceptStatus = true,
    onVideoReset?: (remainingMs: number) => void,
  ): void {
    const reply = decodeControlReply(data);
    if (!reply) return;
    try {
      switch (reply.kind) {
        case "ready":
          onReady?.(reply.canControl);
          break;
        case "result":
          this.pending.get(reply.id)?.(
            reply.executed ? undefined : controlFailure(reply.payload),
          );
          break;
        case "video-reset":
          if (acceptStatus) onVideoReset?.(reply.remainingMs);
          break;
        case "status":
          if (acceptStatus) this.onMessage?.(reply.payload);
          break;
      }
    } catch {
      // Ignore rejected control notifications.
    }
  }

  private cancelActivePointers(): void {
    for (const { payload, channel } of this.activePointers.values()) {
      try {
        channel.send(
          JSON.stringify({
            ...payload,
            id: this.nextRequestId(),
            eventType: "cancel",
          }),
        );
      } catch {
        // The original channel may already have closed.
      }
    }
    this.activePointers.clear();
  }

  private disconnect(reason: string): void {
    this.cancelActivePointers();
    this.pressedKeys.clear();
    this.demand.abort(new Error(reason));
    for (const finish of this.pending.values()) finish(new Error(reason));
    const socket = this.controlWs;
    this.controlWs = null;
    this.authorizedControlWs = null;
    this.controlWsReady = null;
    this.reliableDataChannel = null;
    this.movementDataChannel = null;
    if (
      socket?.readyState === WebSocket.OPEN ||
      socket?.readyState === WebSocket.CONNECTING
    ) {
      socket.close(1000, reason);
    }
  }

  private async postPublic(
    path: string,
    payload: JsonRecord,
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.sessionId)
      throw new Error("No viewer control session is available.");
    const response = await fetch(
      displayRequestPath(
        `/rebroid/display/public/sessions/${encodeURIComponent(this.sessionId)}/${path}`,
      ),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([signal, AbortSignal.timeout(responseWaitMs)]),
      },
    );
    const result: unknown = await response.json().catch(() => null);
    if (
      !response.ok ||
      !isControlRecord(result) ||
      result.ok !== true ||
      result.executed === false
    ) {
      throw controlFailure(result);
    }
  }

  private connectControlWs(): WebSocket | null {
    if (!this.sessionId || !this.lifecycle.hasDemand()) {
      return null;
    }

    if (
      this.controlWs &&
      (this.controlWs.readyState === WebSocket.OPEN ||
        this.controlWs.readyState === WebSocket.CONNECTING)
    ) {
      return this.controlWs;
    }

    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const controlParams = new URLSearchParams({ sessionId: this.sessionId });
    this.controlWs = new WebSocket(
      `${protocol}//${location.host}${displayRequestPath("/rebroid/display/control")}?${controlParams.toString()}`,
    );
    const socket = this.controlWs;
    this.controlWsReady = this.watchControlWs(socket, this.demand.signal);
    return socket;
  }

  // Resolves once the socket is authorized, or false when it closes, fails,
  // times out or demand ends first.
  private watchControlWs(
    socket: WebSocket,
    signal: AbortSignal,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const abort = () => finish(false);
      const finish = (ready: boolean) => {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        resolve(ready);
      };
      const timer = window.setTimeout(abort, connectionWaitMs);
      signal.addEventListener("abort", abort, { once: true });
      socket.onclose = () => {
        this.forgetClosedPointers(socket);
        if (this.controlWs === socket) this.controlWs = null;
        if (this.authorizedControlWs === socket)
          this.authorizedControlWs = null;
        finish(false);
      };
      socket.onerror = () => finish(false);
      const markReady = (canControl: boolean) => {
        if (this.controlWs !== socket) return;
        this.canControlWs = canControl;
        this.authorizedControlWs = socket;
        finish(true);
        this.announceLive();
      };
      socket.onmessage = (event) =>
        this.readReply(event.data, markReady, this.controlWs === socket);
    });
  }

  async send(
    messagePayload: JsonRecord,
    fallbackPath: string,
    fallbackPayload?: JsonRecord,
  ): Promise<void> {
    if (!this.lifecycle.hasDemand())
      throw new Error("The viewer is not active.");
    const signal = this.demand.signal;
    const id = this.nextRequestId();
    const payload = { ...messagePayload, id };
    if (this.inFlight + this.activePointers.size >= maxInFlight)
      throw new Error("The viewer control queue is full.");
    this.inFlight += 1;
    try {
      await dispatchDiscreteControl(
        this.reliableDataChannel,
        () => {
          const socket = this.connectControlWs();
          return {
            socket,
            ready: socket === this.authorizedControlWs || this.controlWsReady,
          };
        },
        connectionWaitMs,
        signal,
        (channel) =>
          this.sendAndConfirm(id, () => channel.send(JSON.stringify(payload))),
        () =>
          this.postPublic(
            fallbackPath,
            fallbackPayload ?? messagePayload,
            signal,
          ),
      );
    } finally {
      this.inFlight -= 1;
    }
  }

  private forgetClosedPointers(channel: LiveControlChannel): void {
    for (const [id, pointer] of this.activePointers) {
      if (pointer.channel === channel) this.activePointers.delete(id);
    }
  }

  // Movement goes over the unordered channel when the pointer started on the
  // reliable one.
  private movementChannelFor(channel: LiveControlChannel): LiveControlChannel {
    return channel === this.reliableDataChannel
      ? (this.movementDataChannel ?? channel)
      : channel;
  }

  private sendPointerMove(pointer: ActivePointer, payload: JsonRecord): void {
    const channel = this.movementChannelFor(pointer.channel);
    if (
      isChannelOpen(channel) &&
      channel.bufferedAmount < maxBufferedLiveBytes
    ) {
      pointer.payload = payload;
      channel.send(JSON.stringify(payload));
    }
  }

  private assertPointerDownAllowed(
    pointer: ActivePointer | undefined,
    channel: LiveControlChannel,
  ): void {
    if (
      pointer ||
      this.activePointers.size >= 2 ||
      this.inFlight + this.activePointers.size + 1 >= maxInFlight
    ) {
      throw new Error("The viewer control queue is full.");
    }
    if (
      [...this.activePointers.values()].some(
        (active) => active.channel !== channel,
      )
    )
      throw new Error("Live pointer controls are reconnecting.");
  }

  /** Sends a phase of a pointer, only over a live channel. */
  async sendPointer(messagePayload: JsonRecord): Promise<void> {
    if (!this.lifecycle.hasDemand())
      throw new Error("The viewer is not active.");
    const requestId = this.nextRequestId();
    const payload: JsonRecord = {
      ...messagePayload,
      type: "touch",
      action: "pointer",
      id: requestId,
    };
    this.recordPointer(payload);
    const id = typeof payload.pointerId === "number" ? payload.pointerId : -1;
    const pointer = this.activePointers.get(id);
    const event = payload.eventType;
    if (event === "move") {
      if (pointer) this.sendPointerMove(pointer, payload);
      return;
    }

    const down = event === "down";
    if (!down && !pointer) return;
    const channel = pointer?.channel ?? this.liveChannel();
    if (!channel) throw new Error("Live pointer controls are unavailable.");
    if (down) this.assertPointerDownAllowed(pointer, channel);
    this.inFlight += 1;
    try {
      await this.sendAndConfirm(requestId, () => {
        channel.send(JSON.stringify(payload));
        if (down) this.activePointers.set(id, { payload, channel });
        else this.activePointers.delete(id);
      });
    } finally {
      this.inFlight -= 1;
    }
  }

  private sendAndConfirm(id: string, dispatch: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const finish = (error?: Error) => {
        window.clearTimeout(timeout);
        this.pending.delete(id);
        if (error) reject(error);
        else resolve();
      };
      const timeout = window.setTimeout(
        () => finish(new Error("The viewer did not confirm the command.")),
        responseWaitMs,
      );
      this.pending.set(id, finish);
      try {
        dispatch();
      } catch {
        finish(new Error("The viewer could not send the command."));
      }
    });
  }

  private receiveParentMessage(event: MessageEvent<unknown>): void {
    if (
      event.origin !== window.location.origin ||
      event.source !== window.parent
    ) {
      return;
    }
    const message = decodeParentControlMessage(event.data);
    if (!message) return;
    if (message.kind === "keyboard-capture") {
      this.keyboardCaptureEnabled = message.enabled;
      return;
    }
    if (message.kind === "record-input") {
      this.recordingInput = message.enabled;
      this.recordedGestures.reset();
      return;
    }
    if (message.kind === "action") {
      this.runParentAction(message);
      return;
    }
    this.forwardParentKey(message);
  }

  private runParentAction({ command, requestId }: ParentActionMessage): void {
    const reply = (error?: unknown) => {
      if (requestId === undefined) return;
      window.parent.postMessage(
        {
          type: viewerMessageType.controlResult,
          requestId,
          ok: error === undefined,
          message: error instanceof Error ? error.message : undefined,
        } satisfies ViewerControlResultMessage,
        window.location.origin,
      );
    };
    if (this.presentation?.isCompact()) {
      reply(new Error("The mini-player is read-only while collapsed."));
      return;
    }
    void this.send({ type: "action", command }, "actions", { command }).then(
      () => {
        const known = viewerCommands.find((item) => item === command);
        if (known)
          this.reportRecordedInput({ kind: "command", command: known });
        reply();
      },
      reply,
    );
  }

  private recordPointer(payload: JsonRecord): void {
    if (!this.recordingInput || this.presentation?.isCompact()) return;
    const { pointerId, eventType, x, y, videoWidth, videoHeight } = payload;
    if (
      typeof pointerId !== "number" ||
      typeof x !== "number" ||
      typeof y !== "number" ||
      typeof videoWidth !== "number" ||
      typeof videoHeight !== "number" ||
      (eventType !== "down" &&
        eventType !== "move" &&
        eventType !== "up" &&
        eventType !== "cancel")
    )
      return;
    this.recordedGestures.pointer({
      pointerId,
      eventType,
      x,
      y,
      videoWidth,
      videoHeight,
      at: performance.now(),
    });
  }

  private reportRecordedInput(input: RecordedViewerInput): void {
    if (!this.recordingInput) return;
    window.parent.postMessage(
      {
        type: viewerMessageType.recordedInput,
        input,
      } satisfies ViewerRecordedInputMessage,
      window.location.origin,
    );
  }

  private forwardParentKey({
    key,
    eventType,
    payload,
  }: ParentKeyboardMessage): void {
    if (!this.lifecycle.hasDemand()) return;
    if (eventType === "keyup") {
      if (!this.pressedKeys.delete(key)) return;
    } else {
      if (!this.keyboardCaptureEnabled || this.presentation?.isCompact())
        return;
      this.pressedKeys.add(key);
      const typed = typeof payload.key === "string" ? payload.key : "";
      if (typed && payload.repeat !== true && typed.length <= 40)
        this.reportRecordedInput({ kind: "key", key: typed });
    }
    void this.send({ type: "keyboard", ...payload }, "keyboard", payload).catch(
      () => {
        // Input is dropped while the viewer is inactive or the control queue is full.
      },
    );
  }

  sendHover(payload: JsonRecord): void {
    const live = this.liveChannel();
    const channel =
      live === this.reliableDataChannel
        ? (this.movementDataChannel ?? live)
        : live;
    if (
      !this.lifecycle.hasDemand() ||
      this.activePointers.size > 0 ||
      !channel ||
      !isChannelOpen(channel) ||
      channel.bufferedAmount >= maxBufferedLiveBytes
    )
      return;
    try {
      channel.send(
        JSON.stringify({
          ...payload,
          id: this.nextRequestId(),
          type: "touch",
          action: "pointer",
          pointerType: "mouse",
          eventType: "move",
          buttons: 0,
        }),
      );
    } catch {
      // A hover applies only to the live surface.
    }
  }

  sendScroll(payload: JsonRecord): void {
    const channel = this.liveChannel();
    if (
      !this.lifecycle.hasDemand() ||
      !channel ||
      channel.bufferedAmount >= maxBufferedLiveBytes
    )
      return;
    try {
      channel.send(JSON.stringify({ ...payload, type: "scroll" }));
    } catch {
      // Scroll deltas apply only to the live surface.
    }
  }

  /**
   * Tells the display about the state of this viewer. It is not queued: the
   * listeners of {@link onLive} send it again for each new channel. The server
   * keeps it for each connection, so every one that is open hears about it.
   */
  sendState(payload: JsonRecord): void {
    if (!this.lifecycle.hasDemand()) return;
    const channels = [
      this.canControlRtc ? this.reliableDataChannel : null,
      this.canControlWs ? this.authorizedControlWs : null,
    ];
    for (const channel of channels) {
      if (!channel || !isChannelOpen(channel)) continue;
      try {
        channel.send(JSON.stringify({ ...payload, id: this.nextRequestId() }));
      } catch {
        // The next channel sends it again.
      }
    }
  }

  onLive(listener: () => void): void {
    this.liveListeners.add(listener);
  }

  private announceLive(): void {
    if (!this.liveChannel()) return;
    for (const listener of this.liveListeners) listener();
  }

  connect(): WebSocket | null {
    this.connectRequested = true;
    return this.connectControlWs();
  }

  useDataChannels(
    reliable: RTCDataChannel,
    movement?: RTCDataChannel,
    onVideoReset?: (remainingMs: number) => void,
    canControl = true,
  ): void {
    this.reliableDataChannel = reliable;
    this.canControlRtc = canControl;
    this.movementDataChannel = movement ?? null;
    reliable.onmessage = (event) =>
      this.readReply(
        event.data,
        undefined,
        this.reliableDataChannel === reliable,
        onVideoReset,
      );
    if (isChannelOpen(reliable)) this.announceLive();
    else
      reliable.onopen = () => {
        if (this.reliableDataChannel === reliable) this.announceLive();
      };
    reliable.onclose = () => {
      this.forgetClosedPointers(reliable);
      if (this.reliableDataChannel === reliable) {
        this.reliableDataChannel = null;
      }
    };
    if (movement) {
      movement.onclose = () => {
        if (this.movementDataChannel === movement) {
          this.movementDataChannel = null;
        }
      };
    }
  }
}

export function createControlChannel(
  options: ControlChannelOptions,
): ControlChannel {
  const channel = new ViewerControlChannel(options);
  return {
    canSendLiveInput: () => channel.canSendLiveInput(),
    sendHover: (payload) => channel.sendHover(payload),
    sendScroll: (payload) => channel.sendScroll(payload),
    sendState: (payload) => channel.sendState(payload),
    onLive: (listener) => channel.onLive(listener),
    connect: () => channel.connect(),
    useDataChannels: (reliable, movement, onVideoReset, canControl) =>
      channel.useDataChannels(reliable, movement, onVideoReset, canControl),
    sendPointer: (payload) => channel.sendPointer(payload),
    send: (messagePayload, fallbackPath, fallbackPayload) =>
      channel.send(messagePayload, fallbackPath, fallbackPayload),
  };
}

function controlFailure(reply: unknown): Error {
  if (isControlRecord(reply)) {
    switch (reply.code) {
      case "control_reconnecting":
        return new Error(
          "Live controls are reconnecting. Try again in a moment.",
        );
      case "control_not_dispatched":
        return new Error("The command was not sent to the display.");
      case "control_outcome_unknown":
        return new Error(
          "The display may have received the command. Check before retrying.",
        );
    }
  }
  return new Error("The display did not execute the command.");
}
