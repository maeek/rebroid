/* oxlint-disable no-redeclare -- a type may share the name of its values */

export const ApplicationProfileMode = {
  Persistent: 'persistent',
  Temporary: 'temporary',
} as const;
export type ApplicationProfileMode =
  (typeof ApplicationProfileMode)[keyof typeof ApplicationProfileMode];
