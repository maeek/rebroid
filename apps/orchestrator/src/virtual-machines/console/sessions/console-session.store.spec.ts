import {
  admitWindowMs,
  ConsoleSessionStore,
  type ConsoleLimits,
} from './console-session.store';

const limits: ConsoleLimits = {
  maxPerMachine: 2,
  maxPerUser: 3,
  maxSessions: 4,
};
const input = (userId: string, uuid: string) => ({
  userId,
  scope: 'owner' as const,
  hostId: 'a',
  uuid,
  domainId: 7,
  capabilities: { control: false, clipboard: false },
});

describe('console session store', () => {
  let store: ConsoleSessionStore;

  beforeEach(() => {
    store = new ConsoleSessionStore();
  });

  const mint = (userId: string, uuid: string, now = 0) => {
    const result = store.mint(input(userId, uuid), limits, now);
    if (!('session' in result)) throw new Error(`Limit ${result.limit}.`);
    return result.session;
  };
  const refusal = (userId: string, uuid: string, now = 0) =>
    store.mint(input(userId, uuid), limits, now);

  it('gives every session its own id and a minute to be opened', () => {
    const first = mint('alice', 'm1', 1_000);
    const second = mint('alice', 'm1', 1_000);

    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.id).not.toBe(second.id);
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

  it('refuses past the per-machine limit', () => {
    mint('alice', 'm1');
    mint('bob', 'm1');

    expect(refusal('carol', 'm1')).toEqual({ limit: 'machine' });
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
    expect(refusal('carol', 'm1')).toEqual({ limit: 'machine' });

    store.remove(first);
    expect(refusal('carol', 'm1')).toHaveProperty('session');
    expect(refusal('dave', 'm1', admitWindowMs)).toHaveProperty('session');
  });

  it('keeps an open session past its window', () => {
    const session = mint('alice', 'm1');
    session.open = true;

    mint('bob', 'm1', admitWindowMs * 2);

    expect(refusal('carol', 'm1', admitWindowMs * 2)).toEqual({
      limit: 'machine',
    });
  });

  it('counts the other open sessions of a machine, a user and in all', () => {
    const own = mint('alice', 'm1');
    const sameMachine = mint('bob', 'm1');
    const sameUser = mint('alice', 'm2');
    const unrelated = mint('carol', 'm3');
    for (const session of [own, sameMachine, sameUser, unrelated]) {
      session.open = true;
    }

    expect(store.openCounts(own)).toEqual({ machine: 1, user: 1, total: 3 });
  });

  it('lists the sessions nobody took yet, and forgets the unopened ones', () => {
    const waiting = mint('alice', 'm1');
    const taken = mint('alice', 'm2');
    store.claim(taken.id, 1);
    const opened = mint('alice', 'm3');
    store.claim(opened.id, 1);
    opened.open = true;

    expect(store.pending(() => true)).toEqual([waiting]);

    store.clearPending();

    expect(store.claim(waiting.id, 1)).toBeNull();
    expect(store.openCounts(waiting)).toEqual({
      machine: 0,
      user: 1,
      total: 1,
    });
  });
});
