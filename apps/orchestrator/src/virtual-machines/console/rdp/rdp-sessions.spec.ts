import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { ConsoleViewer, ViewerClose } from '../../testing/console-viewer';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
  type MintedSession,
} from '../../testing/console-world';
import { rdpAnswerOf } from '../../testing/rdp-answer';
import {
  connectionRequest,
  FakeRdpGuest,
  type FakeRdpGuestOptions,
} from '../../../console-sessions/rdp/testing/fake-rdp-guest';
import { clientRequest } from '../../../console-sessions/rdp/testing/rdcleanpath-client';

const [seedA, seedB] = seedHosts(['a', 'b']);
const { web } = machines;

describe('RDP sessions (Seam 1)', () => {
  let w: ConsoleWorld;
  let guest: FakeRdpGuest;

  /** Moves the clock and lets what that triggers run, including the pongs. */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await vi.advanceTimersByTimeAsync(Math.min(left, 500));
      await w.flush(2);
    }
  };

  const closing = async (viewer: ConsoleViewer) => {
    let result: ViewerClose | undefined;
    void viewer.closed.then((value) => {
      result = value;
    });
    for (let step = 0; step < 50 && !result; step += 1) await advance(100);
    if (!result) throw new Error('The viewer did not close.');
    return result;
  };

  const useGuest = (options: FakeRdpGuestOptions = {}) => {
    guest = new FakeRdpGuest(options);
    w.fake.useRdpEndpoints(() => guest.connect());
  };

  const connect = async (ref?: MachineRef, caller?: Record<string, string>) => {
    const response = await w.mintRdp(ref, caller);
    if (response.statusCode !== 201) throw new Error(response.body);
    return w.connect(response.json<MintedSession>().sessionId);
  };

  /** Opens a session as far as the browser's RDP client is told it is open. */
  const openRdp = async (ref?: MachineRef, caller?: Record<string, string>) => {
    const viewer = await connect(ref, caller);
    viewer.send(clientRequest(connectionRequest));
    const answer = await rdpAnswerOf(viewer);
    if (answer.error !== null) throw new Error(`Error ${answer.error}.`);
    return { viewer, answer };
  };

  /** Opens a session and goes on with it, so that its certificate is remembered. */
  const useRdp = async (ref?: MachineRef, caller?: Record<string, string>) => {
    const opened = await openRdp(ref, caller);
    opened.viewer.send(Buffer.from('credentials'));
    await w.flush(30);
    return opened;
  };

  /** What a session that must not open answers, and how it closes. */
  const refusal = async (viewer: ConsoleViewer) => {
    viewer.send(clientRequest(connectionRequest));
    const { error, x224 } = await rdpAnswerOf(viewer);
    return { error, x224, ...(await closing(viewer)) };
  };

  const pinned = () => w.world.metadata.rdpOf(web).certificate;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    vi.useFakeTimers();
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'ssh', seed: seedB },
      ]),
    );
    useGuest();
  });

  afterEach(async () => {
    await w.close();
  });

  describe('minting a session', () => {
    const code = async (response: ReturnType<ConsoleWorld['mintRdp']>) => {
      const answer = await response;
      return [answer.statusCode, answer.json<{ code?: string }>().code];
    };

    it.each([
      { control: true, clipboard: false },
      { control: false, clipboard: true },
      { control: false, clipboard: false },
    ])('needs both rights, not only %j', async (capabilities) => {
      expect(
        await code(w.mintRdp(web, consoleCallers.alice, { capabilities })),
      ).toEqual([403, 'rdp_needs_full_access']);
    });

    it('answers 409 console_unavailable_state for a machine that is shut off', async () => {
      expect(await code(w.mintRdp(machines.db))).toEqual([
        409,
        'console_unavailable_state',
      ]);
    });

    it('answers 422 for Rebroid’s own host without the relay, and still opens others', async () => {
      w.relay.installed = false;

      expect(await code(w.mintRdp())).toEqual([422, 'unsupported']);
      expect(
        (await w.mintRdp(machines.ci, consoleCallers.bob)).statusCode,
      ).toBe(201);
    });
  });

  describe('with a saved sign-in', () => {
    const signInId = randomUUID();
    const { alice, admin } = consoleCallers;
    const saved = { username: 'ada', domain: 'OFFICE', password: 'secret' };

    const rdp = (
      method: 'GET' | 'PUT',
      path = '',
      payload?: object,
      caller: Record<string, string> = alice,
    ) =>
      w.app.inject({
        method,
        url: `${w.machineUrl(web)}/console/rdp${path}`,
        headers: caller,
        payload,
      });
    const choose = (
      id: string | null,
      caller?: Record<string, string>,
      address: string | null = null,
    ) => rdp('PUT', '/sign-in', { address, signInId: id }, caller);
    const signInOf = async (
      changes?: object,
      caller?: Record<string, string>,
    ) => {
      const response = await w.mintRdp(web, caller, changes);
      return response.json<{ signIn: unknown }>().signIn;
    };
    const usedBy = async (caller?: Record<string, string>) =>
      (await rdp('GET', '', undefined, caller)).json<{
        signInId: string | null;
      }>().signInId;

    beforeEach(() => {
      w.openedSignIns.set(signInId, saved);
    });

    it('gives it to the browser of the account that chose it, unless that asks for another', async () => {
      Object.assign(w.settings, { maxPerMachine: 20, maxPerUser: 20 });
      expect(await signInOf()).toBeNull();
      expect((await choose(signInId)).json()).toEqual({ signInId });

      expect(await usedBy()).toBe(signInId);
      expect(await usedBy(admin)).toBeNull();
      expect(await signInOf()).toEqual(saved);
      expect(await signInOf({ askSignIn: true })).toBeNull();
      expect(await signInOf({}, admin)).toBeNull();
      expect((await w.mint(web)).json<{ signIn: unknown }>().signIn).toBeNull();

      await choose(null);
      expect(await usedBy()).toBeNull();
      expect(await signInOf()).toBeNull();
    });

    it('is for the address that it was chosen for, and another address ends the sessions', async () => {
      await choose(signInId);
      const { viewer } = await useRdp();

      await rdp('PUT', '/address', { address: '192.0.2.50' }, admin);

      expect(await closing(viewer)).toMatchObject({ reason: 'revoked' });
      expect(await usedBy()).toBeNull();
      expect(await signInOf()).toBeNull();
      const late = await choose(signInId);
      expect([late.statusCode, late.json<{ code: string }>().code]).toEqual([
        409,
        'rdp_address_changed',
      ]);
      expect(await usedBy()).toBeNull();
      await choose(signInId, alice, '192.0.2.50');
      expect(await signInOf()).toEqual(saved);
    });
  });

  describe('opening a session', () => {
    it('closes with protocol_error for a browser that speaks something else', async () => {
      const viewer = await connect();
      viewer.send(Buffer.from('RFB 003.008\n'));

      expect((await rdpAnswerOf(viewer)).error).toBe(1);
      expect(await closing(viewer)).toMatchObject({ reason: 'protocol_error' });
      expect(guest.requests).toEqual([]);
    });
  });

  describe('the guest’s certificate', () => {
    it('opens nothing when it changed, also at another address, until a person trusts it', async () => {
      await useRdp();
      const { fingerprint } = guest.certificate;
      useGuest();
      const changed = guest.certificate.fingerprint;

      expect(await refusal(await connect())).toMatchObject({
        error: 0x4001,
        reason: 'identity_changed',
      });
      w.fake.setGuestAddresses(web.hostId, web.uuid, ['192.0.2.77']);
      expect(await refusal(await connect())).toMatchObject({ error: 0x4001 });
      expect(pinned()).toBe(fingerprint);
      expect(guest.received).toHaveLength(0);

      const trusted = await w.app.inject({
        method: 'PUT',
        url: `${w.machineUrl(web)}/console/rdp/certificate`,
        headers: consoleCallers.alice,
        payload: { fingerprint: changed },
      });
      expect(trusted.statusCode).toBe(200);

      await useRdp();
      expect(pinned()).toBe(changed);
      expect(guest.received.toString()).toBe('credentials');
    });
  });

  describe('what ends a session', () => {
    it('tells the browser’s client about a workflow that starts before the session is open', async () => {
      const sessionId = (await w.mintRdp()).json<MintedSession>().sessionId;
      const response = await w.mintRdp();
      w.automationState.activate(web, 'allow');
      const asked = await w.connect(sessionId);
      expect(await refusal(asked)).toMatchObject({
        error: 0x4002,
        reason: 'workflow',
      });
      w.automationState.deactivate(web);

      useGuest({ answer: null });
      const viewer = await w.connect(response.json<MintedSession>().sessionId);
      viewer.send(clientRequest(connectionRequest));
      await w.flush(30);
      w.automationState.activate(web, 'block');

      expect((await rdpAnswerOf(viewer)).error).toBe(0x4002);
      expect(await closing(viewer)).toMatchObject({ reason: 'workflow' });
    });
  });

  it('logs a session without its address, certificate or credentials', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          lines.push(JSON.stringify(args));
        },
      );
    }
    await useRdp();
    const { fingerprint } = guest.certificate;
    useGuest();
    await refusal(await connect());
    const { viewer } = await useRdp(machines.ci, consoleCallers.bob);
    viewer.close();
    await closing(viewer);

    const all = lines.join('\n');
    expect(all).toContain('vm.console.open');
    expect(all).toContain('"protocol":"rdp"');
    for (const secret of [
      '192.0.2.',
      'credentials',
      fingerprint,
      guest.certificate.fingerprint,
    ]) {
      expect(all).not.toContain(secret);
    }
  });
});
