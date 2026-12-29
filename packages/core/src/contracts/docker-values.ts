/** Values of the Docker contracts that forms in the browser check with, kept apart from zod. */

/** What Docker allows as a name of a container. */
export const containerNamePattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,127}$/;
