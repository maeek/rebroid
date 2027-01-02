import { ForbiddenException } from '@nestjs/common';
import type { ZonesPort } from '../contracts/zones.port';

/** Zones in which every account may use every host but those in `closed`, which stay with administrators. */
export const openZones = (closed: readonly string[] = []): ZonesPort => {
  const mayUse: ZonesPort['mayUse'] = ({ scope }, hostId) =>
    scope === 'all' || !closed.includes(hostId);
  return {
    mayUse,
    assertMayUse: (member, hostId) => {
      if (!mayUse(member, hostId))
        throw new ForbiddenException({ code: 'agent_not_allowed' });
    },
    isForEveryone: (hostId) => !closed.includes(hostId),
    addHost: async () => undefined,
    removeHost: async () => undefined,
    assertExist: () => undefined,
  };
};
