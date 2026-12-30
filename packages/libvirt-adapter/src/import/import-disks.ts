import type { Element } from '@xmldom/xmldom';
import { attribute, firstChild } from '../xml/xml-document';

/** An image that a disk of a file uses, and the format QEMU is told to read it in. */
export type ImageSource = { format: string } & (
  | { kind: 'path'; path: string }
  | { kind: 'volume'; pool: string; volume: string }
);

export const volumeKey = (source: ImageSource) =>
  source.kind === 'path' ? source.path : `${source.pool}/${source.volume}`;

/** libvirt reads an image as raw when the file does not say otherwise. */
const formatOf = (element: Element) => {
  const driver = firstChild(element, 'driver') ?? firstChild(element, 'format');
  return (driver && attribute(driver, 'type')) ?? 'raw';
};

/** The image that a `<disk>`, `<backingStore>` or `<mirror>` names, or null for an empty drive and for one of another kind. */
export const imageOf = (element: Element): ImageSource | null => {
  const source = firstChild(element, 'source');
  if (!source) return null;
  const format = formatOf(element);
  const type = attribute(element, 'type') ?? 'file';
  if (type === 'volume') {
    const pool = attribute(source, 'pool');
    const volume = attribute(source, 'volume');
    return pool && volume ? { kind: 'volume', pool, volume, format } : null;
  }
  if (type !== 'file' && type !== 'block') return null;
  const path = attribute(source, type === 'block' ? 'dev' : 'file');
  return path ? { kind: 'path', path, format } : null;
};

/** The image of a disk and those behind it that the file names too. */
export const imagesOf = (disk: Element): ImageSource[] => {
  const images: ImageSource[] = [];
  let element: Element | null = disk;
  while (element) {
    const image = imageOf(element);
    if (image) images.push(image);
    element = firstChild(element, 'backingStore');
  }
  return images;
};
