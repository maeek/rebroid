import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';

/**
 * Whether something counts as changed by an AI assistant after it is saved. An
 * assistant sets the mark and only a person in the console lifts it. Another
 * token leaves it, so that it cannot launder what an assistant wrote.
 */
export const markAfterSave = (askedBy: RequestSource, current = false) => {
  if (askedBy === requestSources.assistant) return true;
  return askedBy === requestSources.console ? false : current;
};

/** The mark of a run that an assistant asks for. */
export const markOfRun = (askedBy: RequestSource) =>
  askedBy === requestSources.assistant ? { assistant: true as const } : {};
