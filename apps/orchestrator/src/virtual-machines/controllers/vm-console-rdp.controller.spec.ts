import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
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
    vi.useFakeTimers();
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
  });

  describe('GET', () => {
    it('leaves out the addresses of interfaces that only exist inside the guest', async () => {
      const guest = w.fake.insightsPort.guest.bind(w.fake.insightsPort);
      const inner = {
        name: 'docker0',
        mac: '02:42:00:00:00:01',
        addresses: [{ address: '172.17.0.1', prefix: 16, family: 'ipv4' }],
      } as const;
      vi.spyOn(access['insights'], 'guest').mockImplementation(
        async (...args) => {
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
        },
      );

      expect((await read()).addresses).toEqual(['192.0.2.10']);
    });
  });

  describe('PUT certificate', () => {
    beforeEach(() => access.identityOf(web).pin(first));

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
  });
});
