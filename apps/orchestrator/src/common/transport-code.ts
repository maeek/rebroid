/** The code of a broken connection, such as `ECONNREFUSED`, when it is safe to log. */
export const transportCode = (error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined;
  return cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    typeof cause.code === 'string' &&
    /^[A-Z0-9_]{1,64}$/.test(cause.code)
    ? cause.code
    : undefined;
};
