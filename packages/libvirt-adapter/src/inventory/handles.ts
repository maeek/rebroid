import type {
  NonnullDomain,
  NonnullNetwork,
  NonnullStoragePool,
} from '@rebroid/libvirt-rpc';
import { formatUuid } from './uuid';

/**
 * Handles for objects known by UUID, made without asking the daemon. libvirt's
 * drivers find a domain, network or storage pool by the handle's UUID alone;
 * the name only appears in the error for an object that does not exist. So a
 * read needs no lookup round trip before it, and an unknown UUID fails the
 * read itself with libvirt's "no such object" error.
 *
 * Only for reads. A call that must act on one run of a machine looks the
 * domain up, because the lookup's `id` identifies the run.
 */
export const domainHandle = (uuid: Uint8Array): NonnullDomain => ({
  name: formatUuid(uuid),
  uuid,
  id: -1,
});

export const networkHandle = (uuid: Uint8Array): NonnullNetwork => ({
  name: formatUuid(uuid),
  uuid,
});

export const storagePoolHandle = (uuid: Uint8Array): NonnullStoragePool => ({
  name: formatUuid(uuid),
  uuid,
});
