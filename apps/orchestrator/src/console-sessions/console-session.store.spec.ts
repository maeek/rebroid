import { describe, it, expect, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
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

  it('hands a session out once', () => {
    const { id } = mint('alice', 'm1');

    expect(store.claim(id, 1)?.id).toBe(id);
    expect(store.claim(id, 1)).toBeNull();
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
