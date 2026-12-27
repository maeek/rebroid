import type { MachineAnnotation as MachineAnnotationAnswer } from '@rebroid/core/virtual-machines/metadata';
import type { MachineAnnotation } from '../metadata/machine-metadata.rules';

export const machineAnnotationDto = (
  hostId: string,
  uuid: string,
  { ownerUserId, tags, note, displayName, icon, color }: MachineAnnotation,
): MachineAnnotationAnswer => ({
  hostId,
  uuid,
  ownerUserId,
  tags: [...tags],
  note,
  displayName,
  icon,
  color,
});
