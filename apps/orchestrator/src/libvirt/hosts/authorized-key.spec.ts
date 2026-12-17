import { authorizedKeyLine, suggestedSshdConfig } from './authorized-key';

describe('authorizedKeyLine', () => {
  it('restricts the key to the forced libvirt helper', () => {
    expect(authorizedKeyLine('ssh-ed25519 AAAA', 'KVM 1')).toBe(
      'restrict,port-forwarding,command="virt-ssh-helper qemu:///system" ssh-ed25519 AAAA rebroid-KVM-1',
    );
  });

  it('adds from= only for the given addresses', () => {
    expect(
      authorizedKeyLine('ssh-ed25519 AAAA', 'kvm', {
        from: ['10.0.0.1', '10.1.0.0/16'],
      }),
    ).toBe(
      'restrict,port-forwarding,from="10.0.0.1,10.1.0.0/16",command="virt-ssh-helper qemu:///system" ssh-ed25519 AAAA rebroid-kvm',
    );
    expect(
      authorizedKeyLine('ssh-ed25519 AAAA', 'kvm', { from: [] }),
    ).not.toContain('from=');
  });

  it('refuses an address that could break out of the option', () => {
    expect(() =>
      authorizedKeyLine('ssh-ed25519 AAAA', 'kvm', {
        from: ['1.2.3.4",command="x'],
      }),
    ).toThrow(RangeError);
  });

  it('reduces the host name in the comment to safe characters', () => {
    expect(authorizedKeyLine('k', ' Lab "one"\n#2 ')).toMatch(
      / rebroid-Lab-one-2$/,
    );
  });
});

describe('suggestedSshdConfig', () => {
  it('allows only local forwards and closes reverse forwards, X11 and the tty for the SSH user', () => {
    expect(suggestedSshdConfig('rebroid')).toBe(
      [
        'Match User rebroid',
        '  AllowTcpForwarding local',
        '  AllowStreamLocalForwarding local',
        '  PermitListen none',
        '  X11Forwarding no',
        '  PermitTTY no',
        '',
      ].join('\n'),
    );
  });

  it.each(['', ' ', 'a b', 'root\nMatch All', '-x', 'a;b'])(
    'refuses %j as the SSH user instead of printing a broken block',
    (username) => {
      expect(() => suggestedSshdConfig(username)).toThrow(RangeError);
    },
  );
});
