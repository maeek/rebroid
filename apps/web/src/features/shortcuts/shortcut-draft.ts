import { cutText } from '@rebroid/core/text/cut-text'
import { isDeviceShortcutTarget } from '@/shared/model/shortcut-target'
import {
  isDevice,
  machineTarget,
  workflowMachineKinds,
  workflowMachineType
} from '@/shared/model/workflows/workflow-machine'
import type { WorkflowMachineRef, WorkflowRunMachine, WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type WorkflowShortcutInputSettings = NonNullable<WorkflowShortcutInput['inputSettings']>

export type ProfileBinding = 'current' | 'persistent' | 'temporary'

/** The editable fields of a workflow shortcut. `dirty` turns on with the first edit. */
export type ShortcutDraft = {
  name: string
  workflow: string
  settings?: WorkflowShortcutInputSettings
  /** The chosen machine, also when it is not among those of the account any more. */
  machine?: WorkflowMachineRef
  start: boolean
  openViewer: boolean
  binding: ProfileBinding
  profileName: string
  dirty: boolean
}

type ShortcutWorkflowOption = WorkflowRunTargets['workflows'][number]
type DraftFields = Omit<ShortcutDraft, 'dirty' | 'workflow'>

export type ShortcutDraftAction =
  | { type: 'edit'; fields: Partial<DraftFields> }
  | { type: 'select-workflow'; id: string; workflows: readonly ShortcutWorkflowOption[] }

const savedMachine = (target: WorkflowShortcutInput['target']): WorkflowMachineRef | undefined => {
  if (target.kind === 'none') return undefined
  if (isDeviceShortcutTarget(target)) return { kind: target.kind, id: target.targetDeviceId }
  if (target.kind === 'container')
    return { kind: target.kind, ...(target.hostId !== undefined && { hostId: target.hostId }), id: target.name }
  return target.kind === 'container-workspace' ? target : { kind: target.kind, hostId: target.hostId, id: target.uuid }
}

export function initialShortcutDraft(seed?: WorkflowShortcutInput): ShortcutDraft {
  const managed = seed?.target.kind === 'managed' ? seed.target : undefined
  const pinned = managed?.profile.binding === 'pinned' ? managed.profile : undefined
  return {
    name: seed?.name ?? '',
    workflow: seed?.automationId ?? '',
    settings: seed?.inputSettings,
    machine: seed && savedMachine(seed.target),
    start: managed?.startPolicy === 'start-if-needed',
    openViewer: seed?.presentation === 'open-viewer-on-success',
    binding: pinned?.profileMode ?? 'current',
    profileName: pinned?.profileName ?? 'default',
    dirty: false
  }
}

export function shortcutDraftReducer(draft: ShortcutDraft, action: ShortcutDraftAction): ShortcutDraft {
  if (action.type === 'edit') return { ...draft, ...action.fields, dirty: true }
  const previous = action.workflows.find(item => item.id === draft.workflow)
  const selected = action.workflows.find(item => item.id === action.id)
  const type = selected && workflowMachineType(selected)
  const fits = draft.machine && workflowMachineKinds[draft.machine.kind].type === type
  const keepName = draft.name && draft.name !== previous?.name
  return {
    ...draft,
    workflow: action.id,
    settings: action.id === draft.workflow ? draft.settings : undefined,
    name: keepName ? draft.name : cutText(selected?.name ?? '', 60),
    machine: fits ? draft.machine : undefined,
    dirty: true
  }
}

/** The saved input settings that still match the selected workflow's input revision. */
export function currentInputSettings(draft: ShortcutDraft, workflow?: ShortcutWorkflowOption) {
  const revision = workflow?.inputRevision ?? 0
  return draft.settings?.revision === revision ? draft.settings : undefined
}

function profileOf(draft: ShortcutDraft) {
  if (draft.binding === 'current') return { binding: 'current' as const }
  return {
    binding: 'pinned' as const,
    profileMode: draft.binding,
    profileName: draft.binding === 'temporary' ? 'temporary' : draft.profileName.trim()
  }
}

function targetOf(draft: ShortcutDraft, machine: WorkflowRunMachine | undefined): WorkflowShortcutInput['target'] {
  if (!machine) return { kind: 'none' }
  if (!isDevice(machine)) return machineTarget(machine)
  if (machine.kind === 'external') return { kind: machine.kind, targetDeviceId: machine.id }
  return {
    kind: machine.kind,
    targetDeviceId: machine.id,
    startPolicy: draft.start ? 'start-if-needed' : 'require-running',
    profile: profileOf(draft)
  }
}

/** The screens besides those of devices that the account may open. */
export type OpenableScreens = { console: boolean; container: boolean }

export const noScreens: OpenableScreens = { console: false, container: false }

/** The labels of what opens them. */
export const openLabels = { viewer: 'openViewer', console: 'openConsole', container: 'openContainer' } as const

/** What a shortcut can open after its run: the viewer of a device, a console, or the screen of a container. */
export function screenOf(type: WorkflowMachineType | null | undefined, openable: OpenableScreens) {
  if (type === 'android') return 'viewer'
  if (type === 'container-workspace' && openable.container) return 'container'
  return type === 'virtual-machine' && openable.console ? 'console' : null
}

export function canSaveShortcutDraft(
  draft: ShortcutDraft,
  workflow?: ShortcutWorkflowOption,
  machine?: WorkflowRunMachine
) {
  if (!draft.name.trim() || !workflow) return false
  if (workflowMachineType(workflow) === null) return true
  if (!machine) return false
  return !(machine.kind === 'managed' && draft.binding === 'persistent' && !draft.profileName.trim())
}

export function shortcutDraftInput(
  draft: ShortcutDraft,
  workflow: ShortcutWorkflowOption,
  /** Undefined for a workflow that runs without one. */
  machine: WorkflowRunMachine | undefined,
  openable: OpenableScreens
): WorkflowShortcutInput {
  const settings = currentInputSettings(draft, workflow)
  return {
    name: draft.name.trim(),
    automationId: draft.workflow,
    ...((workflow.inputs?.length || workflow.resourceInputs?.length) && {
      inputSettings: {
        revision: workflow.inputRevision ?? 0,
        textValues: settings?.textValues ?? {},
        askBeforeRun: settings?.askBeforeRun ?? false
      }
    }),
    presentation:
      draft.openViewer && screenOf(workflowMachineType(workflow), openable) ? 'open-viewer-on-success' : 'stay-here',
    target: targetOf(draft, machine)
  }
}
