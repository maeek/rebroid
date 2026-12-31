import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DomainControlState, ErrorNumber } from '@rebroid/libvirt-rpc';
import type { LibvirtClient, NonnullDomain } from '@rebroid/libvirt-rpc';
import { libvirtError } from '../testing/fake-libvirt';
import { isJobTaken, readDomainXml } from './domain-xml';

const dom = { name: 'vm', uuid: new Uint8Array(16), id: 1 } as NonnullDomain;

const setup = (libVersion: number, controlInfo: () => Promise<unknown>) => {
  const client = {
    libVersion,
    domainGetControlInfo: vi.fn(controlInfo),
    domainGetXmlDesc: vi.fn(async () => ({ xml: '<domain/>' })),
  };
  const read = () =>
    readDomainXml(
      client as unknown as LibvirtClient,
      { dom, flags: 0 },
      new AbortController().signal,
    );
  return { client, read };
};

const state = (value: number) => async () => ({ state: value });

beforeEach(() => vi.useFakeTimers());

describe('readDomainXml', () => {
  it('reads at once where the XML takes no job of the machine', async () => {
    const { client, read } = setup(10_010_000, state(DomainControlState.JOB));
    await expect(read()).resolves.toBe('<domain/>');
    expect(client.domainGetControlInfo).not.toHaveBeenCalled();
  });

  it('waits for the job another call holds', async () => {
    let taken = true;
    const { client, read } = setup(11_000_000, async () => ({
      state: taken ? DomainControlState.JOB : DomainControlState.OK,
    }));
    const xml = read();
    await vi.advanceTimersByTimeAsync(300);
    expect(client.domainGetXmlDesc).not.toHaveBeenCalled();
    taken = false;
    await vi.advanceTimersByTimeAsync(50);
    await expect(xml).resolves.toBe('<domain/>');
  });

  it('gives up after a second with host_busy, and never asks for the XML', async () => {
    const { client, read } = setup(
      12_010_000,
      state(DomainControlState.OCCUPIED),
    );
    const failure = read().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(1_050);
    expect(isJobTaken(await failure)).toBe(true);
    expect(client.domainGetXmlDesc).not.toHaveBeenCalled();
  });

  it('reads a machine that is off, which has no control state', async () => {
    const { read } = setup(12_010_000, () =>
      Promise.reject(libvirtError(ErrorNumber.ERR_OPERATION_INVALID)),
    );
    await expect(read()).resolves.toBe('<domain/>');
  });
});
