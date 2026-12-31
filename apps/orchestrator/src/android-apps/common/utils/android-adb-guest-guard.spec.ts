import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { adbGuestGuardScript } from './android-adb-guest-guard';

const run = (script: string, stubs: string) =>
  spawnSync('sh', ['-c', `${stubs}\n${script}`], { encoding: 'utf8' });

describe('ADB guest guard', () => {
  it('rejects an invalid port', () => {
    expect(() => adbGuestGuardScript(0, true)).toThrow('valid TCP ADB port');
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
});
