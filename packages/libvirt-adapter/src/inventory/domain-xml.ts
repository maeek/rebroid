import {
  DomainControlState,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { abortableSleep } from '../connection/abortable';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/**
 * Since this release `virDomainGetXMLDesc` starts a job of the machine, and
 * waits 30 s for the job another call holds.
 */
const XML_STARTS_JOB_SINCE = 11_000_000;

const JOB_WAIT_MS = 1_000;
const JOB_POLL_MS = 50;

/** A machine's XML, for a change: it waits for the machine's job in the daemon, like the change itself. */
export const domainXml = async (
  client: LibvirtClient,
  { dom, flags }: { dom: NonnullDomain; flags: number },
  signal: AbortSignal,
): Promise<string> => {
  const { xml } = await client.domainGetXmlDesc({ dom, flags }, { signal });
  return xml;
};

/** Whether a call holds the machine's job. A machine that is off has none, which libvirt reports as an error. */
const jobTaken = async (
  client: LibvirtClient,
  dom: NonnullDomain,
  signal: AbortSignal,
): Promise<boolean> => {
  try {
    const { state } = await client.domainGetControlInfo(
      { dom, flags: 0 },
      { signal },
    );
    return state !== DomainControlState.OK;
  } catch (error) {
    if (error instanceof LibvirtError) return false;
    throw error;
  }
};

/**
 * A machine's XML, for the lanes of reads the daemon answers at once. There a
 * machine that hangs must not hold the connection, so this waits for the
 * machine's job outside the daemon and gives up with `host_busy`.
 */
export const readDomainXml = async (
  client: LibvirtClient,
  { dom, flags }: { dom: NonnullDomain; flags: number },
  signal: AbortSignal,
): Promise<string> => {
  if (client.libVersion >= XML_STARTS_JOB_SINCE) {
    const giveUpAt = performance.now() + JOB_WAIT_MS;
    while (await jobTaken(client, dom, signal)) {
      if (performance.now() >= giveUpAt) {
        throw new LibvirtAdapterError('Timeout', undefined, 'host_busy');
      }
      await abortableSleep(JOB_POLL_MS, signal);
    }
  }
  return domainXml(client, { dom, flags }, signal);
};

/** The machine's job stayed taken, so `readDomainXml` gave up. */
export const isJobTaken = (error: unknown): boolean =>
  error instanceof LibvirtAdapterError && error.reason === 'host_busy';
