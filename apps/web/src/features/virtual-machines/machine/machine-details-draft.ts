import { machineMetadataLimits } from '@/shared/model/virtual-machines/machine-metadata-limits'
import type { VirtualMachineMetadataInput, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { MachineIconKey } from '@rebroid/core/machines/icons'

export type MachineDetailsDraft = {
  displayName: string
  icon: MachineIconKey | null
  tags: string[]
  note: string
}

export type MachineDetailsErrors = {
  displayName?: 'tooLong'
  tags?: 'tooMany'
  note?: 'tooLong'
}

type DraftSource = Pick<VirtualMachineSummary, 'name' | 'displayName' | 'icon' | 'tags' | 'note'>

/** The dialog opens with the machine's stored details; with no display name it shows the libvirt name. */
export const draftFromMachine = (machine: DraftSource): MachineDetailsDraft => ({
  displayName: machine.displayName ?? machine.name,
  icon: machine.icon,
  tags: [...machine.tags],
  note: machine.note
})

/** Why a tag typed into the field cannot be added, or null when it can. */
export const tagProblem = (draft: string, tags: readonly string[]): 'tooLong' | 'tooMany' | null => {
  const tag = draft.trim()
  if (tag === '' || tags.includes(tag)) return null
  if (tag.length > machineMetadataLimits.maxTagLength) return 'tooLong'
  return tags.length >= machineMetadataLimits.maxTags ? 'tooMany' : null
}

export const validateDraft = (draft: MachineDetailsDraft): MachineDetailsErrors => {
  const errors: MachineDetailsErrors = {}
  if (draft.displayName.trim().length > machineMetadataLimits.maxDisplayNameLength) errors.displayName = 'tooLong'
  if (draft.tags.length > machineMetadataLimits.maxTags) errors.tags = 'tooMany'
  if (draft.note.length > machineMetadataLimits.maxNoteLength) errors.note = 'tooLong'
  return errors
}

/**
 * The fields that differ from the stored machine, as the details action takes them; fields left out stay. A display
 * name left empty or equal to the libvirt name stores none, so the machine shows its libvirt name.
 */
export const changedDetails = (machine: DraftSource, draft: MachineDetailsDraft): VirtualMachineMetadataInput => {
  const changes: VirtualMachineMetadataInput = {}
  const trimmed = draft.displayName.trim()
  const displayName = trimmed === '' || trimmed === machine.name ? null : trimmed
  if (displayName !== machine.displayName) changes.displayName = displayName
  if (draft.icon !== machine.icon) changes.icon = draft.icon
  if (draft.tags.join('\n') !== machine.tags.join('\n')) changes.tags = draft.tags
  if (draft.note !== machine.note) changes.note = draft.note
  return changes
}
