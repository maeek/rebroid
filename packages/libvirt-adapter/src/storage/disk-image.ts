import { posix } from 'node:path';
import { addAbortSignal } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { LibvirtClient, NonnullStorageVol } from '@rebroid/libvirt-rpc';
import { libvirtErrorKind } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { attribute, firstChild, parseXml, textOf } from '../xml/xml-document';
import { bytesOf } from '../xml/xml-quantities';

export interface VolumeFacts {
  path: string | null;
  /** The format libvirt reads the volume in. A block device, and a volume without a format, is `raw`. */
  format: string;
  capacityBytes: number | null;
}

export const volumeFacts = (xml: string): VolumeFacts => {
  const { root } = parseXml(xml, 'volume');
  const target = firstChild(root, 'target');
  const format = target ? firstChild(target, 'format') : null;
  // The format of a partition is its type, such as `linux`.
  const isBlock = attribute(root, 'type') === 'block';
  return {
    path: target ? textOf(firstChild(target, 'path')) : null,
    format: (!isBlock && format && attribute(format, 'type')) || 'raw',
    capacityBytes: bytesOf(firstChild(root, 'capacity'), 'bytes'),
  };
};

/** QEMU reads these byte for byte, whatever they hold. */
export const isRawFormat = (format: string): boolean =>
  format === 'raw' || format === 'iso';

/** Formats that name no other file, and qcow2, whose header is checked. Others, such as VMDK, can name any. */
const checkedFormats: ReadonlySet<string> = new Set(['qcow2', 'vdi', 'vpc']);

const QCOW2_MAGIC = 0x514649fb;
const QCOW2_V2_HEADER_BYTES = 72;
const QCOW2_V3_HEADER_BYTES = 104;
/** The incompatible feature of an image that keeps its data in another file. */
const QCOW2_EXTERNAL_DATA = 4n;
/** Holds the header, its extensions and the name of the backing file. */
const HEADER_BYTES = 64 * 1024;
const MAX_CHAIN_LENGTH = 32;

const unsafe = () =>
  new LibvirtAdapterError('Unsupported', undefined, 'disk_image_unsafe');

/**
 * The backing file that a qcow2 header names, as it is written there. Null
 * when there is none, or when the image is not qcow2. An image that keeps its
 * data in another file is refused: libvirt does not report which one.
 */
const backingFileOf = (header: Buffer): string | null => {
  if (header.length < 4 || header.readUInt32BE(0) !== QCOW2_MAGIC) return null;
  if (header.length < QCOW2_V2_HEADER_BYTES) throw unsafe();
  if (header.readUInt32BE(4) > 2) {
    if (header.length < QCOW2_V3_HEADER_BYTES) throw unsafe();
    if (header.readBigUInt64BE(72) & QCOW2_EXTERNAL_DATA) throw unsafe();
  }
  const start = header.readBigUInt64BE(8);
  const size = header.readUInt32BE(16);
  if (start === 0n || size === 0) return null;
  if (start + BigInt(size) > BigInt(header.length)) throw unsafe();
  return header.toString('utf8', Number(start), Number(start) + size);
};

/**
 * Where a backing file is, or null for a name that QEMU may read differently
 * than this does: another protocol, a JSON description, or a path that depends
 * on links.
 */
const backingPath = (imagePath: string, name: string): string | null => {
  const [beforeSlash] = name.split('/', 1);
  if (name.includes('\0') || beforeSlash.includes(':')) return null;
  if (name.split('/').includes('..')) return null;
  return posix.resolve(posix.dirname(imagePath), name);
};

const factsOf = async (
  client: LibvirtClient,
  vol: NonnullStorageVol,
  signal: AbortSignal,
): Promise<VolumeFacts> =>
  volumeFacts(
    (await client.storageVolGetXmlDesc({ vol, flags: 0 }, { signal })).xml,
  );

const readHeader = async (
  client: LibvirtClient,
  vol: NonnullStorageVol,
  signal: AbortSignal,
): Promise<Buffer> => {
  const { stream } = await client.storageVolDownload(
    { vol, offset: 0n, length: BigInt(HEADER_BYTES), flags: 0 },
    { signal },
  );
  try {
    return await buffer(addAbortSignal(signal, stream));
  } catch (error) {
    // The stream ends with an error of its own, which would hide that the deadline passed.
    signal.throwIfAborted();
    throw error;
  }
};

const poolVolumeAt = async (
  client: LibvirtClient,
  path: string,
  signal: AbortSignal,
): Promise<NonnullStorageVol> => {
  try {
    return (await client.storageVolLookupByPath({ path }, { signal })).vol;
  } catch (error) {
    if (libvirtErrorKind(error) === 'NotFound') throw unsafe();
    throw error;
  }
};

/**
 * Refuses an image that makes QEMU open a file outside the host's storage
 * pools. libvirt takes the format of a volume from its content, and a guest
 * writes all of the content of a raw disk. So a guest can turn its disk into an
 * image that names a file of the host, which the next machine that uses the
 * disk, or a copy of it, would read. `format` is the one the volume is about to
 * be read in.
 */
export const assertImageStaysInPools = async (
  client: LibvirtClient,
  vol: NonnullStorageVol,
  format: string,
  signal: AbortSignal,
): Promise<void> => {
  if (isRawFormat(format)) return;
  if (!checkedFormats.has(format)) throw unsafe();
  let image = vol;
  let { path } = await factsOf(client, image, signal);
  for (let depth = 0; depth < MAX_CHAIN_LENGTH; depth += 1) {
    const name = backingFileOf(await readHeader(client, image, signal));
    if (name === null) return;
    const backing = path && backingPath(path, name);
    if (!backing) throw unsafe();
    image = await poolVolumeAt(client, backing, signal);
    const facts = await factsOf(client, image, signal);
    // QEMU may look for the format of a backing image itself, so a raw one is checked too.
    if (!isRawFormat(facts.format) && !checkedFormats.has(facts.format)) {
      throw unsafe();
    }
    path = facts.path;
  }
  throw unsafe();
};
