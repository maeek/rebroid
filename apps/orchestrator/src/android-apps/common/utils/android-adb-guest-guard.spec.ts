import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { androidBootProbeCommand } from '../../provisioning/utils/android-apps-android-provisioning.utils';
import { adbGuestGuardScript } from './android-adb-guest-guard';

const run = (script: string, stubs: string) =>
  spawnSync('sh', ['-c', `${stubs}\n${script}`], { encoding: 'utf8' });

describe('ADB guest guard', () => {
  it('rejects an invalid port', () => {
    expect(() => adbGuestGuardScript(0, true)).toThrow('valid TCP ADB port');
  });

  it('blocks the ADB port on loopback, and apps from every local port on a privileged device', () => {
    const result = run(
      `${adbGuestGuardScript(5555, true)}\nadb_guard\necho "partial=$adb_guard_partial"`,
      [
        `iptables() { case "$*" in *" -C "*) return 1;; *) echo "$*";; esac; }`,
        'ip6tables() { iptables "$@"; }',
      ].join('\n'),
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      '-w 2 -I INPUT 1 -i lo -p tcp --dport 5555 -j DROP',
    );
    expect(result.stdout).toContain(
      '-w 2 -I OUTPUT 1 -p tcp -m owner --uid-owner 10000-2147483647 -m addrtype --dst-type LOCAL -j DROP',
    );
    expect(result.stdout).toContain('partial=\n');
  });

  it('keeps the port rule and reports reduced protection without the owner match', () => {
    const result = run(
      `${adbGuestGuardScript(5555, true)}\nadb_guard\necho "status=$? partial=$adb_guard_partial"`,
      [
        `iptables() { case "$*" in *" -C "*) return 1;; *" -m owner "*) echo "Bad value" >&2; return 2;; *) echo "$*";; esac; }`,
        'ip6tables() { iptables "$@"; }',
      ].join('\n'),
    );
    expect(result.stdout).toContain('--dport 5555');
    expect(result.stdout).toContain('status=0 partial=1');
    expect(result.stderr).toBe('');
  });

  it('inserts the drop rule only when it is missing', () => {
    const stubs = (present: boolean) =>
      [
        `iptables() { case "$*" in *" -C "*) ${present ? 'return 0' : 'return 1'};; *) echo "$*";; esac; }`,
        'ip6tables() { iptables "$@"; }',
      ].join('\n');
    const missing = run(
      `${adbGuestGuardScript(5555, false)}\nadb_guard`,
      stubs(false),
    );
    expect(missing.status).toBe(0);
    expect(missing.stdout).toContain(
      '-w 2 -I INPUT 1 -i lo -p tcp --dport 5555 -j DROP',
    );
    expect(missing.stdout).not.toContain('-m owner');
    const present = run(
      `${adbGuestGuardScript(5555, false)}\nadb_guard`,
      stubs(true),
    );
    expect(present.status).toBe(0);
    expect(present.stdout).toBe('');
  });

  it('keeps reporting boot readiness when the guard cannot be installed yet', () => {
    const command = androidBootProbeCommand(5555, true);
    const result = run(
      command.at(-1)!,
      [
        "getprop() { printf '%s\\n' '[dev.bootcomplete]: [1]'; }",
        'iptables() { return 4; }',
        'ip6tables() { return 4; }',
      ].join('\n'),
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('dev.bootcomplete=1\n');
  });
});
