/** Entries of an `authorized_keys` `from=` list: no quotes, commas or whitespace. */
export const authorizedKeyAddressPattern = /^[A-Za-z0-9.:*?/!_-]+$/;

/** The SSH users a host may have: they also go into the suggested `sshd_config`. */
export const sshUserPattern = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;

/** The comment on the suggested line: `rebroid-` and the host's name, reduced to safe characters. */
const commentFor = (hostName: string) =>
  `rebroid-${hostName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')}`.replace(
    /-$/,
    '',
  );

/**
 * The suggested `authorized_keys` line. `restrict` turns off every
 * forwarding and tty feature; `port-forwarding` turns TCP and Unix-socket
 * forwarding back on together (OpenSSH has one flag for both), which console
 * channels to QEMU's sockets and to RDP in the guests need; the forced command leaves only the libvirt
 * helper for sessions; `from=` limits the key to the addresses the admin gave.
 */
export const authorizedKeyLine = (
  publicKey: string,
  hostName: string,
  from: string[] = [],
): string => {
  if (!from.every((address) => authorizedKeyAddressPattern.test(address))) {
    throw new RangeError('Invalid address for from=.');
  }
  const restrictions = [
    'restrict',
    'port-forwarding',
    ...(from.length > 0 ? [`from="${from.join(',')}"`] : []),
    'command="virt-ssh-helper qemu:///system"',
  ];
  return `${restrictions.join(',')} ${publicKey} ${commentFor(hostName)}`;
};

/**
 * The suggested `sshd_config` block for the host's SSH user: it closes what
 * can be closed while the console channels stay open (reverse forwards,
 * X11, a tty). RDP needs local TCP forwarding, and OpenSSH cannot close it
 * without closing Unix-socket channels as well: checked on OpenSSH 10.0, `AllowTcpForwarding no` or `remote` and any
 * `PermitOpen` entry also refuse `direct-streamlocal`, and `local` allows both.
 */
export const suggestedSshdConfig = (username: string): string => {
  // The DTO requires a string, so an invalid user fails here instead of printing a broken block.
  if (!sshUserPattern.test(username)) {
    throw new RangeError('Invalid SSH user for the Match block.');
  }
  return [
    `Match User ${username}`,
    '  AllowTcpForwarding local',
    '  AllowStreamLocalForwarding local',
    '  PermitListen none',
    '  X11Forwarding no',
    '  PermitTTY no',
    '',
  ].join('\n');
};
