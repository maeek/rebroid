/**
 * Who a request is for, as the BFF decides from the user's permissions:
 * `all` sees every machine on every host and the host-level objects (admins),
 * `owner` sees only the machines the user owns. `userId` is the calling user
 * in both cases; actions and activity use it as the actor.
 */
export interface Caller {
  userId: string;
  scope: 'all' | 'owner';
  /** The user's account groups, which decide the hosts it may start machines on. None when it is absent. */
  groupIds?: readonly string[];
}

/** Whether a caller may see a machine that has this owner. A machine without an owner is for `all` only. */
export const canSeeMachine = (
  caller: Caller,
  ownerUserId: string | null,
): boolean =>
  caller.scope === 'all' ||
  (ownerUserId !== null && ownerUserId === caller.userId);
