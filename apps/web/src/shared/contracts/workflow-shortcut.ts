import type { RunnableAutomationOption } from './automation'
import type { ContainerTargetRef, VirtualMachineTargetRef } from '@rebroid/core/automation/targets'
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
      /** The run of a virtual machine or a container, or null when the account may not open it. A device lists its own. */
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
    | ContainerTargetRef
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
  targetName: string
  workflowName: string
}

export interface DeviceShortcutInput {
  kind: 'device'
  name: string
  target: { kind: 'managed' | 'external'; targetDeviceId: string }
}
export interface DeviceShortcut extends DeviceShortcutInput, ShortcutIdentity {
  schemaVersion: 1
  createdAt: string
  updatedAt: string
  targetName: string
}
export type SavedShortcut = WorkflowShortcut | DeviceShortcut
export type ShortcutDeviceOption = { kind: 'managed' | 'external'; id: string; name: string; description?: string }

export interface ShortcutOptions {
  canBrowseExternal: boolean
  workflows: RunnableAutomationOption[]
  targets: ShortcutDeviceOption[]
}
