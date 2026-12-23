import {
  planText,
  type KeyboardLayoutId,
  type PlannedStroke,
} from '@rebroid/rfb/keyboard';
import type { VmConsoleKeyEvent } from '../../contracts/vm-console-automation.port';

export interface TypingPlan {
  events: VmConsoleKeyEvent[];
  /** The distinct characters that no key produces, in order of first appearance. */
  untypable: string[];
}

/** Shift and AltGr are held while the key is pressed. */
const eventsOfStroke = (stroke: PlannedStroke): VmConsoleKeyEvent[] => {
  const events: VmConsoleKeyEvent[] = [];
  if (stroke.shift) events.push({ code: 'ShiftLeft', down: true });
  if (stroke.altGr) events.push({ code: 'AltRight', down: true });
  events.push(
    { code: stroke.code, down: true },
    { code: stroke.code, down: false },
  );
  if (stroke.altGr) events.push({ code: 'AltRight', down: false });
  if (stroke.shift) events.push({ code: 'ShiftLeft', down: false });
  return events;
};

/** The key events that type a text on a guest with this layout. */
export const planTyping = (
  text: string,
  layout: KeyboardLayoutId,
): TypingPlan => {
  const { strokes, unmapped } = planText(text, layout);
  return {
    events: strokes.flatMap(eventsOfStroke),
    untypable: [...new Set(unmapped.flatMap((run) => [...run.text]))],
  };
};
