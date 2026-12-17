import {
  planText,
  type KeyboardLayoutId,
  type PlannedStroke,
} from '@rebroid/rfb/keyboard';
import type { VmConsoleKeyEvent } from '../../contracts/vm-console-automation.port';

/** What one piece of a text takes: some key events, or a run to paste. */
export type TypingStep =
  | { kind: 'keys'; events: VmConsoleKeyEvent[] }
  | { kind: 'paste'; text: string };

export interface TypingPlan {
  steps: TypingStep[];
  /** The distinct characters that need the clipboard, in order of first appearance. */
  pasted: string[];
}

/** Ctrl+V. */
export const defaultPasteChord: readonly VmConsoleKeyEvent[] = [
  { code: 'ControlLeft', down: true },
  { code: 'KeyV', down: true },
  { code: 'KeyV', down: false },
  { code: 'ControlLeft', down: false },
];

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

/**
 * Splits a text into what the layout types and what has to be pasted, in the
 * order of the text. Runs of characters no key produces become one paste
 * each; everything around them is key events.
 */
export const planTyping = (
  text: string,
  layout: KeyboardLayoutId,
): TypingPlan => {
  const plan = planText(text, layout);
  const steps: TypingStep[] = [];
  const pasted = new Set<string>();
  const keys = (strokes: readonly PlannedStroke[]) => {
    if (strokes.length === 0) return;
    steps.push({ kind: 'keys', events: strokes.flatMap(eventsOfStroke) });
  };
  let next = 0;
  for (const run of plan.unmapped) {
    let end = next;
    while (end < plan.strokes.length && plan.strokes[end].offset < run.offset) {
      end += 1;
    }
    keys(plan.strokes.slice(next, end));
    next = end;
    steps.push({ kind: 'paste', text: run.text });
    for (const character of run.text) pasted.add(character);
  }
  keys(plan.strokes.slice(next));
  return { steps, pasted: [...pasted] };
};
