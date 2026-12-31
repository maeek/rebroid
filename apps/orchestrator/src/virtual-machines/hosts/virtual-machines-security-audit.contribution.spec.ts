import { describe, it, expect } from 'vitest';
import {
  virtualMachinesSecurityChecks,
  type VirtualMachinesSecurityInput,
} from './virtual-machines-security-audit.contribution';

const statusOf = (input: VirtualMachinesSecurityInput, id: string) =>
  virtualMachinesSecurityChecks(input).find((check) => check.id === id);

describe('virtualMachinesSecurityChecks', () => {
  const host = {
    username: 'rebroid',
    pinned: true,
    keyChanged: false,
    keyUnavailable: false,
  };
  const console = {
    maxPerMachine: 4,
    maxPerUser: 4,
    maxSessions: 64,
    idleMinutes: 60,
    maxHours: 8,
  };

  it('checks only the console limits without SSH hosts', () => {
    const checks = virtualMachinesSecurityChecks({ sshHosts: [], console });
    expect(checks.map((check) => check.id)).toEqual(['vm_console_limits']);
    expect(checks[0]?.status).toBe('in_place');
  });

  it('rates host key pinning by the worst host', () => {
    const status = (hosts: (typeof host)[]) =>
      statusOf({ sshHosts: hosts, console }, 'vm_host_key_pinning');
    expect(status([host])).toEqual({
      id: 'vm_host_key_pinning',
      status: 'in_place',
      observed: '1/1',
    });
    expect(status([host, { ...host, pinned: false }])?.status).toBe('review');
    expect(
      status([host, { ...host, pinned: false, keyChanged: true }])?.status,
    ).toBe('attention');
  });

  it('flags a host key the keyring cannot open', () => {
    const input = (keyUnavailable: boolean) => ({
      sshHosts: [{ ...host, keyUnavailable }],
      console,
    });
    expect(statusOf(input(false), 'vm_host_key_storage')?.status).toBe(
      'in_place',
    );
    expect(statusOf(input(true), 'vm_host_key_storage')?.status).toBe(
      'attention',
    );
  });

  it('always asks for review of the SSH key restrictions and lists the users', () => {
    expect(
      statusOf(
        {
          sshHosts: [host, { ...host, username: 'root' }],
          console,
        },
        'vm_ssh_access',
      ),
    ).toEqual({
      id: 'vm_ssh_access',
      status: 'review',
      observed: 'rebroid, root',
    });
  });

  it('asks for review of more consoles than the ceilings', () => {
    expect(
      statusOf(
        {
          sshHosts: [],
          console: { ...console, maxPerUser: 32 },
        },
        'vm_console_limits',
      )?.status,
    ).toBe('review');
  });

  it('does not rate the time limits, and says when there are none', () => {
    expect(
      statusOf(
        {
          sshHosts: [],
          console: { ...console, idleMinutes: null, maxHours: null },
        },
        'vm_console_limits',
      ),
    ).toEqual({
      id: 'vm_console_limits',
      status: 'in_place',
      observed: 'no idle limit, no time limit, 4 per user',
    });
  });
});
