import { vi } from 'vitest';
import { Readable } from 'node:stream';
import { ErrorNumber } from '@rebroid/libvirt-rpc';
import { libvirtError } from './fake-libvirt';

/** The start of a qcow2 image as `qemu-img` writes it, with what it names besides itself. */
export const qcow2Header = ({
  backing = '',
  dataFile = false,
  version = 3,
}: { backing?: string; dataFile?: boolean; version?: 2 | 3 } = {}): Buffer => {
  const header = Buffer.alloc(4096);
  const name = Buffer.from(backing);
  header.writeUInt32BE(0x514649fb, 0);
  header.writeUInt32BE(version, 4);
  if (name.length > 0) {
    header.writeBigUInt64BE(1024n, 8);
    header.writeUInt32BE(name.length, 16);
    name.copy(header, 1024);
  }
  if (version === 3) {
    header.writeBigUInt64BE(dataFile ? 4n : 0n, 72);
    header.writeUInt32BE(104, 100);
  }
  return header;
};

export interface FakeImage {
  /** The format libvirt reports; null when it reports none. */
  format: string | null;
  content?: Buffer;
  type?: 'file' | 'block';
}

/** The storage calls of a client whose only pool `images` holds `images`, by path. */
export const imageClient = (images: Record<string, FakeImage>) => {
  const pool = { name: 'images', uuid: Buffer.alloc(16, 0x11) };
  const volOf = (path: string) => {
    if (!images[path]) throw libvirtError(ErrorNumber.ERR_NO_STORAGE_VOL);
    return { pool: pool.name, name: path.split('/').at(-1) ?? '', key: path };
  };
  type Vol = { vol: { key: string } };
  return {
    storagePoolLookupByUuid: vi.fn(async () => ({ pool })),
    storagePoolLookupByName: vi.fn(async () => ({ pool })),
    storageVolLookupByName: vi.fn(async ({ name }: { name: string }) => ({
      vol: volOf(`/images/${name}`),
    })),
    storageVolLookupByPath: vi.fn(async ({ path }: { path: string }) => ({
      vol: volOf(path),
    })),
    storageVolGetXmlDesc: vi.fn(async ({ vol: { key } }: Vol) => {
      const { format, type = 'file' } = images[key];
      const formatXml = format ? `<format type="${format}"/>` : '';
      return {
        xml: `<volume type="${type}"><capacity unit="bytes">1073741824</capacity><target><path>${key}</path>${formatXml}</target></volume>`,
      };
    }),
    storageVolDownload: vi.fn(async ({ vol: { key } }: Vol) => ({
      stream: Readable.from([images[key].content ?? Buffer.alloc(4096)]),
    })),
  };
};
