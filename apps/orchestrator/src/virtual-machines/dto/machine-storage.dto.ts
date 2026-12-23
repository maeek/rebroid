import type {
  BeginBackup,
  CreateCheckpoint,
  StartBlockJob,
} from '@rebroid/core/virtual-machines/storage';
import type {
  BackupRequest,
  BlockJobRequest,
  CheckpointRequest,
} from '@rebroid/libvirt-adapter/contracts';

/** The job request, or the field without which its kind cannot start as the caller meant it. */
export const blockJobRequestOf = (
  dto: StartBlockJob,
): BlockJobRequest | { missing: keyof StartBlockJob } => {
  const speed = dto.bandwidthMiBs ? { bandwidthMiBs: dto.bandwidthMiBs } : {};
  if (dto.kind === 'pull') return { kind: 'pull', ...speed };
  if (dto.kind === 'rebase')
    return { kind: 'rebase', base: dto.base ?? null, ...speed };
  if (dto.kind === 'commit') {
    const { active = false, base, top } = dto;
    if (typeof base !== 'number') return { missing: 'base' };
    if (active !== (top === undefined)) return { missing: 'top' };
    if (!dto.expectedChainRevision) return { missing: 'expectedChainRevision' };
    return {
      kind: 'commit',
      active,
      base,
      ...(top === undefined ? {} : { top }),
      ...speed,
    };
  }
  if (!dto.destination) return { missing: 'destination' };
  return {
    kind: 'copy',
    destination: { type: 'file', ...dto.destination },
    shallow: dto.shallow ?? false,
    reuseExternal: dto.reuseExternal ?? false,
    ...speed,
  };
};

export const checkpointRequestOf = ({
  description,
  ...request
}: CreateCheckpoint): CheckpointRequest => ({
  ...request,
  ...(description ? { description } : {}),
});

export const backupRequestOf = (dto: BeginBackup): BackupRequest => ({
  ...dto,
  format: 'qcow2',
});
