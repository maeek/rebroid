import type { AssistantMark } from '@rebroid/core/access/assistant-mark';
import {
  assistantsOfSource,
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';

/**
 * Which AI assistants something counts as changed by after it is saved. An
 * assistant sets the mark and only a person in the console lifts it. Another
 * token leaves it, so that it cannot launder what an assistant wrote.
 */
export const markAfterSave = (
  askedBy: RequestSource,
  current: AssistantMark | null = null,
): AssistantMark | null => {
  const assistants = assistantsOfSource(askedBy);
  if (assistants) return assistants;
  return askedBy === requestSources.console ? null : current;
};

/** The mark of a run that an assistant asks for. */
export const markOfRun = (askedBy: RequestSource) => {
  const assistant = assistantsOfSource(askedBy);
  return assistant ? { assistant } : {};
};
