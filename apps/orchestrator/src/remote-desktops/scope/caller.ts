/**
 * Who a request is for, as the BFF decides from the user's permissions: `all`
 * sees every remote desktop (administrators), `owner` only those the user owns.
 */
export interface Caller {
  userId: string;
  scope: 'all' | 'owner';
  /** They decide which hosts the account may connect from. */
  groupIds?: readonly string[];
}

export const canSeeDesktop = (
  { userId, scope }: Caller,
  ownerUserId: string,
): boolean => scope === 'all' || ownerUserId === userId;
