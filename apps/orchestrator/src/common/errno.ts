/** Whether a Node system error carries the given errno code, such as `EEXIST`. */
export const hasErrnoCode = (error: unknown, code: string) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === code;

/** Whether a filesystem call failed because the path does not exist. */
export const isMissingFileError = (error: unknown) =>
  hasErrnoCode(error, 'ENOENT');
