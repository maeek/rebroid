/** The text of whatever was thrown. Reads `message` by its shape, because an Error of another realm is no `Error` here. */
export const getErrorMessage = (error: unknown, fallback: string): string => {
  const message: unknown =
    typeof error === 'object' && error !== null && 'message' in error
      ? error.message
      : error;
  return typeof message === 'string' && message ? message : fallback;
};
