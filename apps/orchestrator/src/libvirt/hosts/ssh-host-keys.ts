import type { SshHostKeys } from '@rebroid/libvirt-adapter/ssh';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import type { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';
import type { HostKeyPins } from './host-key-pins';
import type { HostPrivateKeys } from './host-private-keys';

export const DEFAULT_SSH_PORT = 22;

/** Where an SSH host is reached. */
export const sshAddressOf = ({ address, port, username }: LibvirtHost) => ({
  address: address ?? '',
  port: port ?? DEFAULT_SSH_PORT,
  username: username ?? '',
});

/** The stored keys of an SSH host, for its connections. */
export const sshHostKeys = (
  { id, pinnedFingerprint }: LibvirtHost,
  deps: {
    repository: LibvirtHostsRepository;
    pins: HostKeyPins;
    privateKeys: HostPrivateKeys;
  },
): SshHostKeys => ({
  pinnedFingerprint,
  pin: (fingerprint) => deps.pins.pin(id, fingerprint),
  presented: (fingerprint) => deps.pins.presented(id, fingerprint),
  stored: async () => {
    const record = await deps.repository.findById(id);
    return {
      current: record?.sealedPrivateKey ?? null,
      pending: record?.pendingSealedPrivateKey ?? null,
    };
  },
  open: (sealed) => deps.privateKeys.open(id, sealed),
  promote: (sealedPending) =>
    deps.repository.promotePendingKey(id, sealedPending),
});
