import { isMachineUuid } from '../contracts/libvirt-host';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/** libvirt's 16 UUID bytes as the canonical lower-case string. */
export const formatUuid = (bytes: Uint8Array): string => {
  const hex = Buffer.from(bytes).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
};

/** The 16 bytes of a canonical UUID string, or null when it is not one. */
export const parseUuid = (text: string): Uint8Array | null =>
  isMachineUuid(text)
    ? new Uint8Array(Buffer.from(text.replaceAll('-', ''), 'hex'))
    : null;

/** The 16 bytes of a machine UUID; `NotFound` for a string that is not one. */
export const uuidBytes = (uuid: string): Uint8Array => {
  const bytes = parseUuid(uuid);
  if (!bytes) throw new LibvirtAdapterError('NotFound');
  return bytes;
};

/** The key an object's calls are lined up by, from its UUID in either case. */
export const subjectOf = (uuid: string): string => formatUuid(uuidBytes(uuid));
