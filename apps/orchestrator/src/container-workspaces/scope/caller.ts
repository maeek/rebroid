/**
 * Who a request is for, as the BFF decides from the user's permissions: `all`
 * sees every workspace (administrators), `owner` only those the user owns.
 */
export interface Caller {
  userId: string;
  scope: 'all' | 'owner';
  /** The user's account groups, which decide the templates it may use. None when it is absent. */
  groupIds?: readonly string[];
}

/** Whether a caller may see a workspace that has this owner. One without an owner is for `all` only. */
export const canSeeWorkspace = (
  caller: Caller,
  ownerUserId: string | null,
): boolean =>
  caller.scope === 'all' ||
  (ownerUserId !== null && ownerUserId === caller.userId);
