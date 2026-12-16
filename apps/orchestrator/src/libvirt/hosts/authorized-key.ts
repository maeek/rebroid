import {
  isAuthorizedKeyAddress,
  type PublicKeyOptions,
} from '../contracts/remote-host';

/** The comment on the suggested line: `rebroid-` and the host's name, reduced to safe characters. */
const commentFor = (hostName: string) =>
  `rebroid-${hostName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')}`.replace(
    /-$/,
    '',
  );

/**
 * The suggested `authorized_keys` line. `restrict` turns off every
 * forwarding and tty feature; the forced command leaves only the libvirt
 * helper; `from=` limits the key to the addresses the admin gave.
 */
export const authorizedKeyLine = (
  publicKey: string,
  hostName: string,
  options: PublicKeyOptions = {},
): string => {
  const from = options.from ?? [];
  if (!from.every(isAuthorizedKeyAddress)) {
    throw new RangeError('Invalid address for from=.');
  }
  const restrictions = [
    'restrict',
    ...(from.length > 0 ? [`from="${from.join(',')}"`] : []),
    'command="virt-ssh-helper qemu:///system"',
  ];
  return `${restrictions.join(',')} ${publicKey} ${commentFor(hostName)}`;
};
