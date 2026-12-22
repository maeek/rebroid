import type { Logger } from '@nestjs/common';
import {
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import pLimit from 'p-limit';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { XmlParseError } from '../xml/xml-document';
import { domainHandle } from './handles';

/**
 * Objects of one list read at once. Their calls go out together, so a list
 * costs a few round trips instead of one per object; the pool spreads them
 * over its connections.
 */
export const READ_CONCURRENCY = 32;

/**
 * Calls one read may have waiting for QEMU, a guest or storage at once.
 * libvirtd runs 5 calls per client and then stops reading that connection, so
 * a machine that hangs must not take them all: other machines share it.
 */
export const SLOW_CONCURRENCY = 3;

/**
 * Bounds the slow calls of one read, over all of its parts. Create one per
 * read and send every call through it that the daemon cannot answer itself.
 */
export const slowCalls = (): (<T>(call: () => Promise<T>) => Promise<T>) => {
  const limit = pLimit(SLOW_CONCURRENCY);
  return (call) => limit(call);
};

/**
 * Marks a read that was sent before it was known to be needed. Its failure
 * only counts for a caller that awaits it.
 */
export const speculative = <T>(read: Promise<T>): Promise<T> => {
  read.catch(() => undefined);
  return read;
};

/**
 * The answers of reads that were sent together, in one round trip. When
 * several fail, the first in the list is reported, whichever answer came back
 * first: put the machine's lookup first, so one that is gone is `NotFound`.
 */
export const together = async <Reads extends readonly unknown[]>(
  reads: readonly [...Reads],
): Promise<{ -readonly [Key in keyof Reads]: Awaited<Reads[Key]> }> => {
  for (const read of reads) {
    if (read instanceof Promise) void speculative(read);
  }
  const answers: unknown[] = [];
  for (const read of reads) answers.push(await read);
  return answers as { -readonly [Key in keyof Reads]: Awaited<Reads[Key]> };
};

/** Tells the libvirt errors with one of `codes` from every other failure. */
export const hasCode =
  (codes: ReadonlySet<number>) =>
  (error: unknown): boolean =>
    error instanceof LibvirtError && codes.has(error.code);

/**
 * Runs reads the host may not be able to answer: null for the errors
 * `isUnavailable` accepts, while other failures still fail the call. Which
 * errors those are differs per feature.
 */
export const optionalRead =
  (isUnavailable: (error: unknown) => boolean) =>
  async <T>(read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      if (isUnavailable(error)) return null;
      throw error;
    }
  };

/** Reads XML; one that cannot be read is `Failed`. Its text may hold paths, so only `message` is logged. */
export const xmlReader =
  (logger: Logger, message: string) =>
  <T>(read: () => T): T => {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof XmlParseError)) throw error;
      logger.warn(message);
      throw new LibvirtAdapterError('Failed');
    }
  };

/** A machine as its lookup found it; `dom.id` identifies the run. */
export interface FoundMachine {
  dom: NonnullDomain;
  running: boolean;
  persistent: boolean;
}

/** Looks a machine up and asks whether it has a stored definition, in one round trip. */
export const findMachine = async (
  client: LibvirtClient,
  uuid: Uint8Array,
  signal: AbortSignal,
): Promise<FoundMachine> => {
  const [{ dom }, { persistent }] = await together([
    client.domainLookupByUuid({ uuid }, { signal }),
    client.domainIsPersistent({ dom: domainHandle(uuid) }, { signal }),
  ]);
  return { dom, running: dom.id >= 0, persistent: persistent !== 0 };
};
