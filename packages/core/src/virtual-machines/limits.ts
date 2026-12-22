/**
 * Limits that forms, path checks and the request schemas share. This file has
 * no zod, so browser code can import it.
 */

/** Letters, digits, dot, dash and underscore, starting with a letter or digit. */
export const snapshotNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const snapshotNameMaxLength = 64;
export const snapshotDescriptionMaxLength = 500;
