/** Whether the connection itself failed, so the other side cannot have seen the request. */
export const connectionNeverMade = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  if ('syscall' in error)
    return error.syscall === 'connect' || error.syscall === 'getaddrinfo';
  // Node tries every address of a name and reports the failures together.
  if ('errors' in error && Array.isArray(error.errors))
    return error.errors.length > 0 && error.errors.every(connectionNeverMade);
  return 'cause' in error && connectionNeverMade(error.cause);
};
