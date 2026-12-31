import { describe, it, expect } from 'vitest';
import type { RestoreStagingResult } from './restore-stager.port';
import { machinesStartingEmpty } from './empty-machines';

const device = (id: string, ...volumes: string[]) => ({
  id,
  name: id,
  volumes: volumes.map((volumeName) => ({ volumeName, profiles: [] })),
});

const restored = (
  parts: {
    devices?: ReturnType<typeof device>[];
    workspaces?: Array<{ id: string; name: string; homeVolume: string | null }>;
    backedUp?: string[];
  } = {},
) =>
  ({
    manifest: {
      volumes: (parts.backedUp ?? []).map((applicationId) => ({
        applicationId,
      })),
    },
    orchestrator: {
      devices: parts.devices ?? [],
      workspaces: parts.workspaces ?? [],
    },
  }) as unknown as RestoreStagingResult;

describe('machinesStartingEmpty', () => {
  it('names a device only when no profile has a volume here and the backup holds none', () => {
    const staging = restored({
      devices: [
        device('one-profile-here', 'here', 'gone'),
        device('gone', 'gone'),
        device('backed-up', 'gone'),
        device('without-volumes'),
      ],
      backedUp: ['backed-up'],
    });
    expect(machinesStartingEmpty(staging, new Set(['here']))).toEqual([
      { kind: 'android', id: 'gone', name: 'gone' },
    ]);
  });

  it('leaves out containers that keep no files', () => {
    const staging = restored({
      workspaces: [
        { id: 'kept', name: 'Kept', homeVolume: 'here' },
        { id: 'lost', name: 'Lost', homeVolume: 'gone' },
        { id: 'temporary', name: 'Temporary', homeVolume: null },
      ],
    });
    expect(machinesStartingEmpty(staging, new Set(['here']))).toEqual([
      { kind: 'container-workspace', id: 'lost', name: 'Lost' },
    ]);
  });
});
