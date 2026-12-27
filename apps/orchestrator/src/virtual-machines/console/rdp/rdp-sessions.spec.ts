import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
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
import { rdpHandshakeMs } from '../../../console-sessions/rdp/rdp-handshake';
import {
  connectionConfirm,
  connectionRequest,
  FakeRdpGuest,
  type FakeRdpGuestOptions,
  negotiationFailure,
} from '../../../console-sessions/rdp/testing/fake-rdp-guest';
import { clientRequest } from '../../../console-sessions/rdp/testing/rdcleanpath-client';
import { testCertificate } from '../../../console-sessions/rdp/testing/test-certificate';

const [seedA, seedB] = seedHosts(['a', 'b']);
const { web } = machines;

describe('RDP sessions (Seam 1)', () => {
  let w: ConsoleWorld;
  let guest: FakeRdpGuest;

  /** Moves the clock and lets what that triggers run, including the pongs. */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await jest.advanceTimersByTimeAsync(Math.min(left, 500));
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
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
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
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('minting a session', () => {
    const code = async (response: ReturnType<ConsoleWorld['mintRdp']>) => {
      const answer = await response;
      return [answer.statusCode, answer.json<{ code?: string }>().code];
    };

    it('gives a session at the same path as VNC, which says what it speaks', async () => {
      const response = await w.mintRdp();

      expect(response.statusCode).toBe(201);
      const session = response.json<MintedSession>();
      expect(session).toMatchObject({
        protocol: 'rdp',
        path: `/console/vm/sessions/${session.sessionId}`,
        capabilities: { control: true, clipboard: true },
      });
      expect(response.body).not.toContain('192.0.2.');
    });

    it.each([
      { control: true, clipboard: false },
      { control: false, clipboard: true },
      { control: false, clipboard: false },
    ])('needs both rights, not only %j', async (capabilities) => {
      expect(
        await code(w.mintRdp(web, consoleCallers.alice, { capabilities })),
      ).toEqual([403, 'rdp_needs_full_access']);
    });

    it('answers 404 outside the caller’s scope, whatever else is wrong', async () => {
      const { statusCode } = await w.mintRdp(
        machines.ci,
        consoleCallers.alice,
        {
          capabilities: { control: false, clipboard: false },
        },
      );

      expect(statusCode).toBe(404);
    });

    it('does not need the VNC console to be set up', async () => {
      const { scratch } = machines;
      w.fake.configureConsole(scratch.hostId, scratch.uuid, { vnc: 'none' });
      w.fake.changeLiveConsole(scratch.hostId, scratch.uuid, { vnc: 'none' });

      expect((await w.mint(scratch, consoleCallers.admin)).statusCode).toBe(
        409,
      );
      expect((await w.mintRdp(scratch, consoleCallers.admin)).statusCode).toBe(
        201,
      );
    });

    it('answers 409 console_unavailable_state for a machine that is shut off', async () => {
      expect(await code(w.mintRdp(machines.db))).toEqual([
        409,
        'console_unavailable_state',
      ]);
    });

    it('answers 409 rdp_address_unknown without an address, unless one was entered', async () => {
      w.fake.setGuestAddresses(web.hostId, web.uuid, []);
      expect(await code(w.mintRdp())).toEqual([409, 'rdp_address_unknown']);

      await w.world.metadata.setRdpAddress(
        { userId: 'admin', scope: 'all' },
        web,
        '192.0.2.50',
      );

      expect((await w.mintRdp()).statusCode).toBe(201);
    });

    it('answers 422 for Rebroid’s own host without the relay, and still opens others', async () => {
      w.relay.installed = false;

      expect(await code(w.mintRdp())).toEqual([422, 'unsupported']);
      expect(
        (await w.mintRdp(machines.ci, consoleCallers.bob)).statusCode,
      ).toBe(201);
    });

    it('lets the session decide when the host is too slow to tell the addresses', async () => {
      w.fake.failNext('getInsights', new LibvirtAdapterError('Timeout'));

      expect((await w.mintRdp()).statusCode).toBe(201);
    });

    it('shares its limits with VNC', async () => {
      w.settings.maxPerMachine = 2;
      await w.mintOk(web);
      expect((await w.mintRdp()).statusCode).toBe(201);

      expect((await w.mintRdp()).statusCode).toBe(429);
      expect((await w.mint(web)).statusCode).toBe(429);
    });

    describe('while a workflow uses the machine', () => {
      const during = { duringAutomation: true };

      it('asks first when viewers may use it', async () => {
        w.automationState.activate(web, 'allow');

        expect(await code(w.mintRdp())).toEqual([409, 'rdp_workflow_active']);
        expect(
          (await w.mintRdp(web, consoleCallers.alice, during)).statusCode,
        ).toBe(201);
      });

      it.each([
        ['its console', () => w.automationState.activate(web, 'block')],
        ['its run', () => w.automationState.blockForRun(web)],
      ])('refuses when %s blocks viewers’ input', async (_label, block) => {
        block();

        expect(
          await code(w.mintRdp(web, consoleCallers.alice, during)),
        ).toEqual([409, 'rdp_blocked_by_workflow']);
      });

      it('does not hold up VNC or another machine', async () => {
        w.automationState.activate(web, 'block');

        expect((await w.mint(web)).statusCode).toBe(201);
        expect(
          (await w.mintRdp(machines.ci, consoleCallers.bob)).statusCode,
        ).toBe(201);
      });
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

    it('is not opened while remote desktops are off, and RDP still is', async () => {
      await choose(signInId);
      w.features.turnOffRemoteDesktops();

      expect(await usedBy()).toBeNull();
      expect(await signInOf()).toBeNull();
      expect((await choose(signInId)).statusCode).not.toBe(200);
      expect((await w.mintRdp()).statusCode).toBe(201);
    });

    it('cannot be chosen for a machine outside the caller’s scope', async () => {
      expect((await choose(signInId, consoleCallers.bob)).statusCode).toBe(404);
    });
  });

  describe('opening a session', () => {
    it('hands the browser’s first message to the guest and answers with its certificate', async () => {
      const { answer } = await openRdp();

      expect(guest.requests).toEqual([connectionRequest]);
      expect(answer).toMatchObject({
        x224: connectionConfirm(),
        chain: [guest.certificate.raw],
        serverAddress: 'guest:3389',
      });
    });

    it('then carries bytes both ways', async () => {
      const { viewer } = await useRdp();
      guest.tls?.write('from the guest');

      expect((await viewer.read(14)).toString()).toBe('from the guest');
      expect(guest.received.toString()).toBe('credentials');
    });

    it('takes a request that is split, and one that came before the session was checked', async () => {
      const response = await w.mintRdp();
      const original = w.consolePort.getRun.bind(w.consolePort);
      let release: () => void = () => undefined;
      jest
        .spyOn(w.consolePort, 'getRun')
        .mockImplementationOnce(async (...args) => {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return original(...args);
        });
      const viewer = await w.connect(response.json<MintedSession>().sessionId);
      const bytes = clientRequest(connectionRequest);

      viewer.send(bytes.subarray(0, 1));
      viewer.send(bytes.subarray(1, 9));
      viewer.send(bytes.subarray(9));
      await w.flush(20);
      release();

      expect((await rdpAnswerOf(viewer)).error).toBeNull();
    });

    it('connects to the address that was entered instead of the found ones', async () => {
      const addresses: string[] = [];
      w.fake.useRdpEndpoints(({ address }) => {
        addresses.push(address);
        return guest.connect();
      });
      await openRdp();
      await w.world.metadata.setRdpAddress(
        { userId: 'admin', scope: 'all' },
        web,
        '192.0.2.50',
      );
      await openRdp();

      expect(addresses).toEqual(['192.0.2.10', '192.0.2.50']);
    });

    it('closes with protocol_error for a browser that speaks something else', async () => {
      const viewer = await connect();
      viewer.send(Buffer.from('RFB 003.008\n'));

      expect((await rdpAnswerOf(viewer)).error).toBe(1);
      expect(await closing(viewer)).toMatchObject({ reason: 'protocol_error' });
      expect(guest.requests).toEqual([]);
    });

    it('tells why the guest did not accept the connection', async () => {
      useGuest({ answer: negotiationFailure() });

      expect(await refusal(await connect())).toMatchObject({
        error: 2,
        x224: negotiationFailure(),
        reason: 'upstream_failed',
      });
    });

    it('tells that the guest is unreachable', async () => {
      const viewer = await connect();
      w.fake.failNext(
        'openRdp',
        new LibvirtAdapterError(
          'ConnectionLost',
          undefined,
          'guest_rdp_unreachable',
        ),
      );

      expect(await refusal(viewer)).toMatchObject({
        error: 103,
        code: 1011,
        reason: 'upstream_failed',
      });
    });

    it('waits longer for a slow guest than for a console, but not forever', async () => {
      useGuest({ answer: null });
      const viewer = await connect();
      viewer.send(clientRequest(connectionRequest));

      await advance(rdpHandshakeMs - 1_000);
      expect(viewer.socket.readyState).toBe(1);
      await advance(2_000);

      expect((await rdpAnswerOf(viewer)).error).toBe(103);
      expect(await closing(viewer)).toMatchObject({
        reason: 'upstream_failed',
      });
    });
  });

  describe('the guest’s certificate', () => {
    it('is remembered once the browser goes on, not before', async () => {
      const { viewer } = await openRdp();
      await w.flush(30);
      expect(pinned()).toBeNull();

      viewer.send(Buffer.from('credentials'));
      await w.flush(30);

      expect(pinned()).toBe(guest.certificate.fingerprint);
    });

    it('is not remembered for a browser that leaves after the answer', async () => {
      const { viewer } = await openRdp();
      viewer.close();
      await closing(viewer);

      expect(pinned()).toBeNull();
    });

    it('opens the next session when it is the same one', async () => {
      await useRdp();
      await useRdp();

      expect(pinned()).toBe(guest.certificate.fingerprint);
    });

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

    it('lets only one of two first sessions go on when they met different ones', async () => {
      const first = await openRdp();
      const firstGuest = guest;
      useGuest({ certificate: testCertificate('other') });
      const second = await openRdp();

      first.viewer.send(Buffer.from('credentials'));
      await w.flush(30);
      second.viewer.send(Buffer.from('credentials'));

      expect(await closing(second.viewer)).toMatchObject({
        reason: 'identity_changed',
      });
      expect(guest.received).toHaveLength(0);
      expect(first.viewer.socket.readyState).toBe(1);
      expect(pinned()).toBe(firstGuest.certificate.fingerprint);
    });
  });

  describe('what ends a session', () => {
    it.each([
      ['machine_stopped', () => w.fake.forceOffMachine(web.hostId, web.uuid)],
      ['revoked', () => w.service.revokeForUsers(['alice'])],
      ['revoked', () => w.features.turnOff()],
      ['workflow', () => w.automationState.activate(web, 'block')],
      ['workflow', () => w.automationState.blockForRun(web)],
    ])('closes with %s at once', async (reason, end) => {
      const { viewer } = await useRdp();

      end();
      await w.flush();

      expect(await closing(viewer)).toMatchObject({ reason });
      expect(guest.connections[0].destroyed).toBe(true);
    });

    it('closes when the account loses one of the rights', async () => {
      const { viewer } = await useRdp();

      w.web.overrides = { capabilities: { control: true, clipboard: false } };
      await advance(10_000);

      expect(await closing(viewer)).toMatchObject({ reason: 'revoked' });
    });

    it('stays open during a workflow that lets viewers in, and beside a VNC console', async () => {
      const { viewer } = await useRdp();
      const vnc = await w.openConsole(web);

      w.automationState.activate(web, 'allow');
      await w.flush();
      expect(viewer.socket.readyState).toBe(1);

      w.automationState.activate(web, 'block');
      expect(await closing(viewer)).toMatchObject({ reason: 'workflow' });
      expect(vnc.viewer.socket.readyState).toBe(1);
    });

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

  it('counts sessions by protocol', async () => {
    await w.openConsole();
    const { viewer } = await useRdp();
    guest.tls?.write('from the guest');
    await viewer.read(14);
    await w.mintRdp(web, consoleCallers.alice, {
      capabilities: { control: true, clipboard: false },
    });
    const count = (name: string, labels: Record<string, string>) =>
      w.metric(`rebroid_vm_console_${name}`, labels);
    const rdp = { protocol: 'rdp' };

    expect(await count('sessions_open', { host: 'a' })).toBe(2);
    expect(await count('sessions_open', { host: 'a', ...rdp })).toBe(1);
    expect(await count('mints_total', { outcome: 'minted', ...rdp })).toBe(1);
    expect(await count('mints_total', { outcome: 'needs_full_access' })).toBe(
      1,
    );
    expect(
      await count('admissions_total', { outcome: 'admitted', ...rdp }),
    ).toBe(1);
    expect(await count('bytes_total', { direction: 'to_guest', ...rdp })).toBe(
      11,
    );
    expect(
      await count('bytes_total', { direction: 'to_browser', ...rdp }),
    ).toBe(14);

    w.fake.forceOffMachine('a', web.uuid);
    await closing(viewer);
    await w.flush();
    expect(await count('sessions_open', { host: 'a', ...rdp })).toBe(0);
    expect(
      await count('closes_total', { reason: 'machine_stopped', ...rdp }),
    ).toBe(1);
  });

  it('logs a session without its address, certificate or credentials', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation((...args: unknown[]) => {
          lines.push(JSON.stringify(args));
        });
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

  it('records in the activity log that a console was opened, once', async () => {
    await useRdp();

    expect(
      (await w.activity()).filter((report) =>
        JSON.stringify(report).includes('console'),
      ),
    ).toHaveLength(1);
  });
});
