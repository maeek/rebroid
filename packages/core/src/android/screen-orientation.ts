/** Orientations a device display can be rotated to, in Android rotation order (0–3). */
export const screenOrientations = [
  "portrait",
  "landscape",
  "reverse-portrait",
  "reverse-landscape",
] as const;

export type ScreenOrientation = (typeof screenOrientations)[number];
