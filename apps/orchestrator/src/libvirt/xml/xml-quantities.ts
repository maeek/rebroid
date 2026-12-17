import type { Element } from '@xmldom/xmldom';
import { attribute, textOf } from './xml-document';

const KIBI = 1024;
const KILO = 1000;

/** The units libvirt accepts in `unit` attributes, in bytes. */
const unitBytes: Readonly<Record<string, number>> = {
  b: 1,
  bytes: 1,
  KB: KILO,
  k: KIBI,
  KiB: KIBI,
  MB: KILO ** 2,
  M: KIBI ** 2,
  MiB: KIBI ** 2,
  GB: KILO ** 3,
  G: KIBI ** 3,
  GiB: KIBI ** 3,
  TB: KILO ** 4,
  T: KIBI ** 4,
  TiB: KIBI ** 4,
  PB: KILO ** 5,
  P: KIBI ** 5,
  PiB: KIBI ** 5,
};

/** An element with a `unit` attribute (such as `<memory unit='KiB'>`) as a byte count, or null when unreadable. */
export const bytesOf = (
  element: Element | null,
  defaultUnit: string,
): number | null =>
  bytesFromText(
    textOf(element),
    element && attribute(element, 'unit'),
    defaultUnit,
  );

/** The byte count for a quantity's text and `unit` attribute, or null when unreadable. */
export const bytesFromText = (
  text: string | null,
  unit: string | null,
  defaultUnit: string,
): number | null => {
  if (text === null) return null;
  const value = Number(text);
  const multiplier = unitBytes[unit ?? defaultUnit];
  if (!Number.isFinite(value) || value < 0 || multiplier === undefined) {
    return null;
  }
  return Math.round(value * multiplier);
};

/** A non-negative integer from text, or null. */
export const integerOf = (text: string | null): number | null => {
  if (text === null || !/^\d+$/.test(text)) return null;
  return Number(text);
};

/** The prefix length of an IPv4 netmask such as `255.255.255.0`, or null when it is not contiguous. */
export const prefixOfNetmask = (netmask: string): number | null => {
  const parts = netmask.split('.').map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  const bits = parts.map((part) => part.toString(2).padStart(8, '0')).join('');
  if (!/^1*0*$/.test(bits)) return null;
  const firstZero = bits.indexOf('0');
  return firstZero === -1 ? 32 : firstZero;
};
