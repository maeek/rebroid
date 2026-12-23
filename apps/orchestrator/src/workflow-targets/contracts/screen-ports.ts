import type { KeyCombination } from '@rebroid/core/automation/key-combination';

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

/** Points on the screen, in the pixels of its pictures. */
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

export type MouseButton = 'left' | 'middle' | 'right';

/** What a desktop takes besides taps and text. Points are those of the pointer. */
export interface DesktopInputPort {
  click(
    input: { x: number; y: number; button: MouseButton; clicks: number },
    signal?: AbortSignal,
  ): Promise<void>;
  /** Turns the wheel by notches. */
  scroll(
    input: { x: number; y: number; direction: 'up' | 'down'; notches: number },
    signal?: AbortSignal,
  ): Promise<void>;
  /** Presses the last key of a combination `times` times while the others are held. */
  press(
    combination: KeyCombination,
    times: number,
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
