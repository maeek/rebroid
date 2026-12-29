import type { VisionDetection } from './vision-observation';
import type { NormalizedPoint } from './vision-geometry';

export type ScreenTextMatch = 'exact' | 'contains';

export interface FoundScreenText extends NormalizedPoint {
  /** The whole line that the text was read in. */
  line: string;
  confidence: number;
}

/** Text recognition mixes up case and spaces more often than a screen means something by them. */
const simplified = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Where a text is among the lines read from a screen, from the top left to the
 * bottom right. A line can hold more than the text, such as a whole menu bar,
 * so the point is where the text is in the line, taking all characters as
 * equally wide.
 */
export const findScreenText = (
  detections: readonly VisionDetection[],
  text: string,
  match: ScreenTextMatch,
): FoundScreenText[] => {
  const wanted = simplified(text);
  if (!wanted) return [];
  return detections
    .flatMap(({ text: read, bounds, center, confidence }) => {
      const line = simplified(read ?? '');
      const start = line.indexOf(wanted);
      if (start === -1 || (match === 'exact' && line !== wanted)) return [];
      const middle = (start + wanted.length / 2) / line.length;
      return [
        {
          line: read ?? '',
          confidence,
          x: bounds.left + bounds.width * middle,
          y: center.y,
        },
      ];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
};

/** All lines read from a screen, from the top left to the bottom right, each with its middle. */
export const screenLines = (detections: readonly VisionDetection[]) =>
  detections
    .flatMap(({ text, center }) => {
      const line = text?.replace(/\s+/g, ' ').trim();
      return line ? [{ text: line, x: center.x, y: center.y }] : [];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
