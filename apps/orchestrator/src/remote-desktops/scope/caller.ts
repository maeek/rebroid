/**
 * Who a request is for, as the BFF decides from the user's permissions: `all`
 * sees every remote desktop (administrators), `owner` only those the user owns.
 */
export interface Caller {
  userId: string;
  scope: 'all' | 'owner';
}

export const canSeeDesktop = (
  { userId, scope }: Caller,
  ownerUserId: string,
): boolean => scope === 'all' || ownerUserId === userId;
