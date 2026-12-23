/** One picture of a screen. */
export interface ScreenPicture {
  mimeType: string;
  dataUrl: string;
  capturedAt: string;
}

/** What is on the screen as a tree, where a machine can tell. */
export interface ScreenUiTree {
  status: 'available' | 'failed';
  xml?: string;
  error?: string;
  diagnostics?: { rawNodeCount: number };
}

export interface ScreenPort {
  capture(signal?: AbortSignal): Promise<ScreenPicture>;
  readUi?(signal?: AbortSignal): Promise<ScreenUiTree>;
  /** Names the run of the machine that the pictures show. Another one makes them worthless as evidence. */
  identity(): string;
}

/** Points on the screen, in its own pixels. */
export interface PointerPort {
  size(signal?: AbortSignal): Promise<{ width: number; height: number }>;
  tap(x: number, y: number, signal?: AbortSignal): Promise<void>;
  swipe(
    input: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      durationMs: number;
    },
    signal?: AbortSignal,
  ): Promise<void>;
}

export interface TextPort {
  type(text: string, signal?: AbortSignal): Promise<void>;
}

/** `supported` is false when the guest does not share its clipboard. */
export interface ClipboardPort {
  read(signal?: AbortSignal): Promise<{ text: string; supported: boolean }>;
  write(text: string, signal?: AbortSignal): Promise<{ supported: boolean }>;
}
