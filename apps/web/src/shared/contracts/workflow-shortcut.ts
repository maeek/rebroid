import type { RunnableAutomationOption, WorkflowConnection } from './automation'
import type {
  ContainerTargetRef,
  ContainerWorkspaceTargetRef,
  VirtualMachineTargetRef
} from '@rebroid/core/automation/targets'
import type { Route } from 'next'

export interface ReviewedShortcutInputs {
  inputRevision: number
  attachmentId?: string
  values: Record<string, string>
}
export interface ShortcutInputReview {
  workflow: RunnableAutomationOption
  values: Record<string, string>
  attachmentId?: string
}
export type ShortcutRunResult =
  | { review: ShortcutInputReview }
  | {
      runId: string
      viewerHref: Route | null
      /** The run of a machine that is not a device, or null when the account may not open it. A device lists its own. */
      runHref?: Route | null
    }

type ShortcutProfile =
  { binding: 'current' } | { binding: 'pinned'; profileMode: 'persistent' | 'temporary'; profileName: string }

export interface WorkflowShortcutInput {
  name: string
  automationId: string
  presentation: 'stay-here' | 'open-viewer-on-success'
  inputSettings?: { revision: number; textValues: Record<string, string>; askBeforeRun: boolean }
  target:
    | {
        kind: 'managed'
        targetDeviceId: string
        startPolicy: 'require-running' | 'start-if-needed'
        profile: ShortcutProfile
      }
    | { kind: 'external'; targetDeviceId: string }
    | VirtualMachineTargetRef
    | ContainerWorkspaceTargetRef
    | ContainerTargetRef
    /** The workflow runs without a machine. */
    | { kind: 'none' }
}

export type ShortcutScope = 'all' | 'managed' | 'external'
export interface ShortcutIdentity {
  id: string
  revision: number
}

export interface WorkflowShortcut extends WorkflowShortcutInput, ShortcutIdentity {
  kind?: 'workflow'
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  /** Empty without a machine. */
  targetName: string
  workflowName: string
  /** An AI assistant changed it last, so its runs keep to the rules for assistants until a person saves it again. */
  changedByAssistant?: true
}

/** The machine that a shortcut opens. */
export type MachineShortcutTarget =
  | { kind: 'managed' | 'external'; targetDeviceId: string }
  | VirtualMachineTargetRef
  | { kind: 'container-workspace' | 'remote-desktop'; id: string }

export type MachineShortcutKind = MachineShortcutTarget['kind']

/** What draws the icon of a machine beside its name: what its kind keeps of these. */
export interface MachinePicture {
  icon?: string | null
  imageId?: string
  color?: string | null
}

export interface MachineShortcutInput {
  /** The stored word for a shortcut that opens a machine of any kind. Only devices had them at first. */
  kind: 'device'
  name: string
  target: MachineShortcutTarget
}
export interface MachineShortcut extends MachineShortcutInput, ShortcutIdentity {
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  targetName: string
  /** Missing until the machine is read. */
  picture?: MachinePicture
  /** The machine could not be read now, so its name is the last one known. */
  unavailable?: true
}
export type SavedShortcut = WorkflowShortcut | MachineShortcut

/** A machine to choose for a shortcut. */
export interface ShortcutMachine {
  target: MachineShortcutTarget
  name: string
  /** Tells it apart from the others of its kind. */
  description?: string
  picture?: MachinePicture
}
export interface ShortcutMachines {
  /** Grouped by kind. */
  machines: ShortcutMachine[]
  /** The kinds whose machines could not all be read, so some may be missing. */
  unread: MachineShortcutKind[]
}

/** A device to choose for a workflow shortcut. */
export type ShortcutDeviceOption = {
  kind: 'managed' | 'external'
  id: string
  name: string
  description?: string
  connection?: WorkflowConnection
}
