/**
 * How consoles are encoded for a browser that takes H.264: `auto` uses the first GPU there is and else the CPU,
 * `software` always the CPU. A path names the render device of the GPU.
 */
export type ConsoleVideo = 'auto' | 'software' | 'off' | `/dev/dri/${string}`;

export const defaultConsoleVideo: ConsoleVideo = 'auto';

export const isConsoleVideo = (value: string): value is ConsoleVideo =>
  ['auto', 'software', 'off'].includes(value) ||
  /^\/dev\/dri\/[\w-]+$/.test(value);
