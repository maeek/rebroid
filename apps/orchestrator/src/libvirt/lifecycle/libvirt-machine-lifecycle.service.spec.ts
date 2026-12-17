import {
  DomainState,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type {
  HostCallFunction,
  HostCallOptions,
} from '../connection/host-call';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { LibvirtMachineLifecycleService } from './libvirt-machine-lifecycle.service';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };
const dom: NonnullDomain = {
  name: 'vm',
  uuid: parseUuid(UUID) as Uint8Array,
  id: -1,
};

describe('LibvirtMachineLifecycleService', () => {
  let state: number;
  const client = {
    domainLookupByUuid: jest.fn(async ({ uuid }: { uuid: Uint8Array }) => {
      if (Buffer.compare(uuid, dom.uuid) !== 0) {
        throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      }
      return { dom };
    }),
    domainGetState: jest.fn(async () => ({ state, reason: 1 })),
    domainCreateWithFlags: jest.fn(),
    domainShutdownFlags: jest.fn(),
    domainDestroyFlags: jest.fn(),
    domainReboot: jest.fn(),
    domainReset: jest.fn(),
    domainSuspend: jest.fn(),
    domainResume: jest.fn(),
    domainSetAutostart: jest.fn(),
  };
  const options: HostCallOptions[] = [];
  const registry = {
    // The real registry applies the deadline and maps errors; this stand-in maps them.
    call: jest.fn(
      async (
        _hostId: string,
        callOptions: HostCallOptions,
        fn: HostCallFunction<unknown>,
      ) => {
        options.push(callOptions);
        try {
          return await fn(
            client as unknown as LibvirtClient,
            new AbortController().signal,
          );
        } catch (error) {
          throw mapLibvirtError(error);
        }
      },
    ),
  };
  const service = new LibvirtMachineLifecycleService(registry as never);

  beforeEach(() => {
    state = DomainState.RUNNING;
    options.length = 0;
    for (const value of Object.values(client)) {
      if (jest.isMockFunction(value)) value.mockClear();
    }
    for (const call of [
      client.domainCreateWithFlags,
      client.domainShutdownFlags,
      client.domainDestroyFlags,
      client.domainReboot,
      client.domainReset,
      client.domainSuspend,
      client.domainResume,
      client.domainSetAutostart,
    ]) {
      call.mockReset();
      call.mockResolvedValue({});
    }
  });

  it('makes each action one lifecycle call with libvirt’s default flags', async () => {
    await service.start(ref);
    await service.shutdown(ref);
    await service.forceOff(ref);
    await service.reboot(ref);
    await service.reset(ref);
    await service.pause(ref);
    await service.resume(ref);
    await service.setAutostart(ref, true);
    await service.setAutostart(ref, false);

    expect(client.domainCreateWithFlags.mock.calls[0][0]).toEqual({
      dom,
      flags: 0,
    });
    // Flag 0 lets libvirt use the guest agent when there is one and ACPI otherwise.
    expect(client.domainShutdownFlags.mock.calls[0][0]).toEqual({
      dom,
      flags: 0,
    });
    expect(client.domainDestroyFlags.mock.calls[0][0]).toEqual({
      dom,
      flags: 0,
    });
    expect(client.domainReboot.mock.calls[0][0]).toEqual({ dom, flags: 0 });
    expect(client.domainReset.mock.calls[0][0]).toEqual({ dom, flags: 0 });
    expect(client.domainSuspend.mock.calls[0][0]).toEqual({ dom });
    expect(client.domainResume.mock.calls[0][0]).toEqual({ dom });
    expect(client.domainSetAutostart.mock.calls.map(([args]) => args)).toEqual([
      { dom, autostart: 1 },
      { dom, autostart: 0 },
    ]);
    expect(options).toHaveLength(9);
    expect(options.every(({ kind }) => kind === 'lifecycle')).toBe(true);
  });

  it('is NotFound for a UUID that is malformed or that libvirt does not know, without a lifecycle call', async () => {
    await expect(
      service.start({ hostId: 'h1', uuid: 'nope' }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await expect(
      service.start({
        hostId: 'h1',
        uuid: '00000000-0000-4000-8000-00000000dead',
      }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(client.domainCreateWithFlags).not.toHaveBeenCalled();
  });

  it('keeps libvirt’s own refusal of a state: OPERATION_INVALID is InvalidState', async () => {
    client.domainDestroyFlags.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_OPERATION_INVALID),
    );

    await expect(service.forceOff(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });
    expect(client.domainGetState).not.toHaveBeenCalled();
  });

  it('reports a generic failure as InvalidState when the state shows the action cannot apply (the test driver words it that way)', async () => {
    state = DomainState.RUNNING;
    client.domainCreateWithFlags.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(service.start(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });

    state = DomainState.SHUTOFF;
    client.domainSuspend.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );
    await expect(service.pause(ref)).rejects.toMatchObject({
      kind: 'InvalidState',
    });
  });

  it('refuses to pause a paused machine without asking libvirt, which QEMU would accept as a no-op', async () => {
    state = DomainState.PAUSED;

    await expect(service.pause(ref)).rejects.toMatchObject({
      name: 'LibvirtAdapterError',
      kind: 'InvalidState',
    });
    expect(client.domainSuspend).not.toHaveBeenCalled();
  });

  it('leaves a generic failure Failed when the state would have allowed the action', async () => {
    state = DomainState.SHUTOFF;
    client.domainCreateWithFlags.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );

    await expect(service.start(ref)).rejects.toMatchObject({ kind: 'Failed' });
  });

  it('leaves a generic failure Failed when the state cannot be read', async () => {
    client.domainGetState.mockRejectedValueOnce(new Error('gone'));
    client.domainCreateWithFlags.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );

    await expect(service.start(ref)).rejects.toMatchObject({ kind: 'Failed' });
  });

  it('maps the other libvirt errors as usual, without reading the state', async () => {
    client.domainReboot.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_NO_SUPPORT),
    );
    await expect(service.reboot(ref)).rejects.toMatchObject({
      kind: 'Unsupported',
    });
    client.domainReset.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_ACCESS_DENIED),
    );
    await expect(service.reset(ref)).rejects.toMatchObject({ kind: 'Denied' });
    expect(client.domainGetState).not.toHaveBeenCalled();
  });

  it('never reclassifies autostart, which has no state to fit', async () => {
    client.domainSetAutostart.mockRejectedValue(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR),
    );

    await expect(service.setAutostart(ref, true)).rejects.toMatchObject({
      kind: 'Failed',
    });
    expect(client.domainGetState).not.toHaveBeenCalled();
  });
});
