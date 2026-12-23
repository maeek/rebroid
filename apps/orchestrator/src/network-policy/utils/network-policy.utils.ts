import type { NetworkPolicyTargetsPort } from '../contracts/network-policy-targets.port';

/**
 * The targets of every kind of machine, each with the source to read it from
 * again. One failing source fails the read, so a partial list never passes for
 * a complete one.
 */
export const readPolicyTargets = async (sources: NetworkPolicyTargetsPort[]) =>
  (
    await Promise.all(
      sources.map(async (source) =>
        (await source.findRestrictedRuntimePolicyTargets()).map((target) => ({
          source,
          target,
        })),
      ),
    )
  ).flat();

export const uniqueStrings = (values: string[]) => [...new Set(values)];

export const extractHostname = (value?: string) => {
  if (!value?.trim()) {
    return null;
  }

  const trimmed = value.trim();
  try {
    const normalized = trimmed.includes('://') ? trimmed : `http://${trimmed}`;
    return new URL(normalized).hostname;
  } catch {
    return trimmed;
  }
};
