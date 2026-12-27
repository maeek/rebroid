import { Logger } from '@nestjs/common';
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { RdpAccessService } from '../console/rdp/rdp-access.service';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../testing/console-world';

const [seedA, seedB] = seedHosts(['a', 'b']);
const { web } = machines;
const first = 'a1'.repeat(32);
const second = 'b2'.repeat(32);
const third = 'c3'.repeat(32);

describe('VmConsoleRdpController', () => {
  let w: ConsoleWorld;
  let access: RdpAccessService;

  const read = async (ref: { hostId: string; uuid: string } = web) => {
    const response = await w.app.inject({
      url: `${w.machineUrl(ref)}/console/rdp`,
      headers: consoleCallers.admin,
    });
    expect(response.statusCode).toBe(200);
    return response.json<MachineRdpInfo>();
  };

  const put = (
    route: 'certificate' | 'address',
    payload: object,
    caller: Record<string, string> = consoleCallers.alice,
    ref: { hostId: string; uuid: string } = web,
  ) =>
    w.app.inject({
      method: 'PUT',
      url: `${w.machineUrl(ref)}/console/rdp/${route}`,
      headers: caller,
      payload,
    });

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
    access = w.app.get(RdpAccessService);
  });

  afterEach(async () => {
    await w.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('GET', () => {
    it('names the addresses of a running machine and no certificate yet', async () => {
      w.fake.setGuestAddresses(web.hostId, web.uuid, [
        '192.0.2.7',
        '127.0.0.1',
      ]);

      expect(await read()).toEqual({
        state: 'available',
        addresses: ['192.0.2.7'],
        storedAddress: null,
        signInId: null,
        certificate: { state: 'none', pinned: null, offered: null },
      });
    });

    it('leaves out the addresses of interfaces that only exist inside the guest', async () => {
      const guest = w.fake.insightsPort.guest.bind(w.fake.insightsPort);
      const inner = {
        name: 'docker0',
        mac: '02:42:00:00:00:01',
        addresses: [{ address: '172.17.0.1', prefix: 16, family: 'ipv4' }],
      } as const;
      jest
        .spyOn(access['insights'], 'guest')
        .mockImplementation(async (...args) => {
          const answer = await guest(...args);
          return {
            ...answer,
            addresses: answer.addresses.map((report) => ({
              ...report,
              interfaces: [
                { ...inner, addresses: [...inner.addresses] },
                ...report.interfaces,
              ],
            })),
          };
        });

      expect((await read()).addresses).toEqual(['192.0.2.10']);
    });

    it('says when there is no address, and that an entered one is enough', async () => {
      w.fake.setGuestAddresses(web.hostId, web.uuid, []);
      expect(await read()).toMatchObject({
        state: 'no-address',
        addresses: [],
      });

      await put('address', { address: '192.0.2.50' }, consoleCallers.admin);

      expect(await read()).toMatchObject({
        state: 'available',
        addresses: [],
        storedAddress: '192.0.2.50',
      });
    });

    it('says when the machine is off', async () => {
      expect(await read(machines.db)).toMatchObject({
        state: 'off',
        addresses: [],
      });
    });

    it('says when Rebroid cannot reach the guests of its own host', async () => {
      w.relay.installed = false;

      expect((await read()).state).toBe('unsupported');
      expect((await read(machines.db)).state).toBe('unsupported');
      expect((await read(machines.ci)).state).toBe('available');
    });

    it('answers 404 outside the caller’s scope and 503 for a host that is away', async () => {
      const get = (ref: { hostId: string; uuid: string }) =>
        w.app.inject({
          url: `${w.machineUrl(ref)}/console/rdp`,
          headers: consoleCallers.alice,
        });
      expect((await get(machines.ci)).statusCode).toBe(404);

      w.fake.drop('a');

      expect((await get(web)).statusCode).toBe(503);
    });
  });

  describe('PUT certificate', () => {
    beforeEach(() => access.identityOf(web).pin(first));

    it('trusts what the guest offered, and only once it did', async () => {
      const early = await put('certificate', { fingerprint: second });
      expect(early.statusCode).toBe(409);
      expect(early.json()).toMatchObject({
        code: 'rdp_certificate_not_offered',
      });

      expect(await access.identityOf(web).accepts(second)).toBe(false);
      expect((await read()).certificate).toEqual({
        state: 'changed',
        pinned: first,
        offered: second,
      });

      const trusted = await put('certificate', { fingerprint: second });
      expect(trusted.statusCode).toBe(200);
      expect(trusted.json()).toEqual({
        state: 'pinned',
        pinned: second,
        offered: null,
      });
      expect(await access.identityOf(web).accepts(second)).toBe(true);
      expect(await access.identityOf(web).accepts(first)).toBe(false);
    });

    it('takes no other certificate than the last one offered', async () => {
      await access.identityOf(web).accepts(second);
      await access.identityOf(web).accepts(third);

      expect(
        (await put('certificate', { fingerprint: second })).statusCode,
      ).toBe(409);
      expect(
        (await put('certificate', { fingerprint: third })).statusCode,
      ).toBe(200);
    });

    it('forgets an offer after 10 minutes, and when the trusted one is back', async () => {
      await access.identityOf(web).accepts(second);
      await jest.advanceTimersByTimeAsync(10 * 60_000);
      expect(
        (await put('certificate', { fingerprint: second })).statusCode,
      ).toBe(409);

      await access.identityOf(web).accepts(second);
      await access.identityOf(web).accepts(first);
      expect(
        (await put('certificate', { fingerprint: second })).statusCode,
      ).toBe(409);
      expect((await read()).certificate.state).toBe('pinned');
    });

    it('does not take an offer of another machine, or from outside the scope', async () => {
      await access.identityOf(web).accepts(second);

      expect(
        (
          await put(
            'certificate',
            { fingerprint: second },
            consoleCallers.bob,
            machines.ci,
          )
        ).statusCode,
      ).toBe(409);
      expect(
        (await put('certificate', { fingerprint: second }, consoleCallers.bob))
          .statusCode,
      ).toBe(404);
    });

    it.each([{}, { fingerprint: 'B2'.repeat(32) }, { fingerprint: null }])(
      'answers 400 for %j',
      async (payload) => {
        expect((await put('certificate', payload)).statusCode).toBe(400);
      },
    );
  });

  describe('PUT address', () => {
    it('sets and clears it for an administrator, and keeps the certificate', async () => {
      await access.identityOf(web).pin(first);

      const set = await put(
        'address',
        { address: ' 192.0.2.50 ' },
        consoleCallers.admin,
      );
      expect(set.statusCode).toBe(200);
      expect(set.json()).toEqual({ address: '192.0.2.50' });
      const cleared = await put(
        'address',
        { address: null },
        consoleCallers.admin,
      );
      expect(cleared.json()).toEqual({ address: null });
      expect((await read()).certificate.pinned).toBe(first);
    });

    it('is refused for the machine’s owner', async () => {
      const response = await put('address', { address: '192.0.2.50' });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ code: 'scope_forbidden' });
    });

    it.each(['guest.example', '127.0.0.1', '192.0.2.50:22'])(
      'answers 400 for %s',
      async (address) => {
        expect(
          (await put('address', { address }, consoleCallers.admin)).statusCode,
        ).toBe(400);
      },
    );
  });
});
