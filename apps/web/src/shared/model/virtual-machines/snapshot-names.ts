/** A snapshot name the orchestrator accepts: letters, digits, dot, dash and underscore, starting with a letter or digit. */
export const snapshotNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export const snapshotNameMaxLength = 64
export const snapshotDescriptionMaxLength = 500
