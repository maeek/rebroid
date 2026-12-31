import { describe, it, expect, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  admitWindowMs,
  ConsoleSessionStore,
  type ConsoleLimits,
  type ConsoleSessionData,
} from './console-session.store';

const limits: ConsoleLimits = {
  maxPerTarget: 2,
  maxPerUser: 3,
  maxSessions: 4,
};
const input = (userId: string, targetKey: string): ConsoleSessionData => ({
  id: randomUUID(),
  userId,
  targetKey,
});

describe('console session store', () => {
  let store: ConsoleSessionStore<ConsoleSessionData>;

  beforeEach(() => {
    store = new ConsoleSessionStore();
  });

  const mint = (userId: string, targetKey: string, now = 0) => {
    const result = store.mint(input(userId, targetKey), limits, now);
    if (!('session' in result)) throw new Error(`Limit ${result.limit}.`);
    return result.session;
  };
  const refusal = (userId: string, targetKey: string, now = 0) =>
    store.mint(input(userId, targetKey), limits, now);

  it('gives every session a minute to be opened', () => {
    const first = mint('alice', 'm1', 1_000);

    expect(first.admitBy).toBe(1_000 + admitWindowMs);
    expect(first.open).toBe(false);
  });

  it('hands a session out once', () => {
    const { id } = mint('alice', 'm1');

    expect(store.claim(id, 1)?.id).toBe(id);
    expect(store.claim(id, 1)).toBeNull();
  });

  it('does not hand out an unknown or expired session', () => {
    const { id } = mint('alice', 'm1');

    expect(store.claim('nope', 1)).toBeNull();
    expect(store.claim(id, admitWindowMs)).toBeNull();
  });

  it('refuses past the per-target limit', () => {
    mint('alice', 'm1');
    mint('bob', 'm1');

    expect(refusal('carol', 'm1')).toEqual({ limit: 'target' });
  });

  it('refuses past the per-user limit', () => {
    mint('alice', 'm1');
    mint('alice', 'm2');
    mint('alice', 'm3');

    expect(refusal('alice', 'm4')).toEqual({ limit: 'user' });
  });

  it('refuses past the limit for all sessions', () => {
    mint('a1', 'm1');
    mint('a2', 'm2');
    mint('a3', 'm3');
    mint('a4', 'm4');

    expect(refusal('a5', 'm5')).toEqual({ limit: 'total' });
  });

  it('counts a session until it is removed or its window passes unopened', () => {
    const first = mint('alice', 'm1');
    mint('bob', 'm1');
    expect(refusal('carol', 'm1')).toEqual({ limit: 'target' });

    store.remove(first);
    expect(refusal('carol', 'm1')).toHaveProperty('session');
    expect(refusal('dave', 'm1', admitWindowMs)).toHaveProperty('session');
  });

  it('keeps a session that a browser took past its window, also before it opens', () => {
    const { id } = mint('alice', 'm1');
    store.claim(id, admitWindowMs - 1);

    mint('bob', 'm1', admitWindowMs * 2);

    expect(refusal('carol', 'm1', admitWindowMs * 2)).toEqual({
      limit: 'target',
    });
  });

  it('counts the other open sessions of a target, a user and in all', () => {
    const own = mint('alice', 'm1');
    const sameTarget = mint('bob', 'm1');
    const sameUser = mint('alice', 'm2');
    const unrelated = mint('carol', 'm3');
    for (const session of [own, sameTarget, sameUser, unrelated]) {
      session.open = true;
    }

    expect(store.openCounts(own)).toEqual({ target: 1, user: 1, total: 3 });
  });

  it('lists the sessions nobody took yet', () => {
    const waiting = mint('alice', 'm1');
    const taken = mint('alice', 'm2');
    store.claim(taken.id, 1);
    const opened = mint('alice', 'm3');
    store.claim(opened.id, 1);
    opened.open = true;

    expect(store.pending(() => true)).toEqual([waiting]);

    expect(store.openCounts(waiting)).toEqual({
      target: 0,
      user: 1,
      total: 1,
    });
  });
});
