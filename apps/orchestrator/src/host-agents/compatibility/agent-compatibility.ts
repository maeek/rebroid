import type { AgentSession } from '@rebroid/agent-protocol';
import type { AgentCompatibility } from '@rebroid/core/contracts/host-agents';
import { compareReleases } from '../../common/release-version';
import agentSupport from './agent-support.json';

/** The release that is being prepared, in `agent-support.json`. */
const NEXT = 'next';
/** What an administrator may leave out, so an agent without it is not behind. */
const OPTIONAL_SERVICES: readonly string[] = ['engine'];

const operationsByRelease: Readonly<Record<string, readonly string[]>> =
  agentSupport.operations;

/** An entry of the list: a name, with `@` and the revision above the first. */
const readEntry = (entry: string) => {
  const [name, revision = '1'] = entry.split('@');
  return { name, revision: Number(revision) };
};

const isIn = (release: string, version: string) =>
  release !== NEXT && (compareReleases(release, version) ?? 1) <= 0;

/** Whether the agent has an entry. Null when neither it nor its version tells. */
const hasEntry = (
  { version, operations }: Pick<AgentSession, 'version' | 'operations'>,
  release: string,
  entry: string,
) => {
  if (operations) {
    const { name, revision } = readEntry(entry);
    return (operations.get(name) ?? 0) >= revision;
  }
  return compareReleases(version, version) === null
    ? null
    : isIn(release, version);
};

const missingOf = (
  agent: Pick<AgentSession, 'version' | 'operations' | 'services'>,
) => {
  const isLeftOut = (entry: string) => {
    const [service] = entry.split('.', 1);
    return (
      OPTIONAL_SERVICES.includes(service) && !agent.services.includes(service)
    );
  };
  const missing = new Set<string>();
  for (const [release, entries] of Object.entries(operationsByRelease)) {
    for (const entry of entries) {
      if (!isLeftOut(entry) && hasEntry(agent, release, entry) === false) {
        missing.add(readEntry(entry).name);
      }
    }
  }
  return [...missing].sort();
};

/**
 * What a connected agent means for this Rebroid. It only informs: an agent is
 * refused for its protocol alone, and its answer to a call decides. What the
 * agent says of itself counts more than its version, which a build from source
 * does not have.
 */
export const compatibilityOf = (
  agent: Pick<AgentSession, 'version' | 'operations' | 'services'>,
  rebroidVersion: string,
): AgentCompatibility => {
  const missing = missingOf(agent);
  const standing = (): AgentCompatibility['standing'] => {
    const { version } = agent;
    if ((compareReleases(version, agentSupport.oldest) ?? 0) < 0) {
      return 'too-old';
    }
    if ((compareReleases(version, rebroidVersion) ?? 0) > 0) return 'newer';
    // An agent that cannot say what it knows is from before this version.
    return missing.length > 0 || !agent.operations ? 'behind' : 'current';
  };
  return {
    standing: standing(),
    supportedFrom: agentSupport.oldest,
    missing,
  };
};
