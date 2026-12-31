import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  OfferedIdentities,
  ServerIdentity,
  type IdentityStorage,
} from './server-identity';

/** The storage of one target, as a table with one row. */
class Row implements IdentityStorage {
  constructor(public value: string | null = null) {}
  read = () => Promise.resolve(this.value);
  pinIfNone = (fingerprint: string) => {
    this.value ??= fingerprint;
    return Promise.resolve(this.value === fingerprint);
  };
  trust = (fingerprint: string) => {
    this.value = fingerprint;
    return Promise.resolve();
  };
}

describe('ServerIdentity', () => {
  const offers = () => new OfferedIdentities();

  beforeEach(() => vi.useFakeTimers());

  it('refuses the second of two first sessions that met different servers', async () => {
    const row = new Row();
    const identity = new ServerIdentity(offers(), 'a', row);
    expect(await identity.accepts('one')).toBe(true);
    expect(await identity.accepts('two')).toBe(true);

    expect(await identity.pin('one')).toBe(true);
    expect(await identity.pin('two')).toBe(false);

    expect(await identity.view()).toEqual({ pinned: 'one', offered: 'two' });
  });

  it('trusts only what the server offered last', async () => {
    const row = new Row('one');
    const identity = new ServerIdentity(offers(), 'a', row);
    expect(await identity.trust('two')).toBe(false);

    expect(await identity.accepts('two')).toBe(false);
    expect(await identity.accepts('three')).toBe(false);
    expect(await identity.trust('two')).toBe(false);
    expect(row.value).toBe('one');
    expect(await identity.trust('three')).toBe(true);

    expect(await identity.view()).toEqual({ pinned: 'three', offered: null });
  });

  it('forgets an offer after 10 minutes, when the trusted server is back, and when told to', async () => {
    const identity = new ServerIdentity(offers(), 'a', new Row('one'));

    await identity.accepts('two');
    vi.advanceTimersByTime(10 * 60_000);
    expect(await identity.trust('two')).toBe(false);

    await identity.accepts('two');
    await identity.accepts('one');
    expect(await identity.trust('two')).toBe(false);

    await identity.accepts('two');
    identity.forgetOffer();
    expect(await identity.trust('two')).toBe(false);
  });
});
