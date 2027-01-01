import type { AutomationFieldRef } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { ManagedKind, ManagedRef } from '@rebroid/core/automation/management/action'

/** A field that takes its value from an input of the workflow, from an earlier step or from the run. */
export type BindingValue = { $input: string } | { $ref: AutomationFieldRef }

/** An input of a workflow that a step runs. The value of a secret is never here. */
export type RunnableInput = {
  key: string
  required?: true
} & ({ type: 'text'; default?: string } | { type: 'secret'; saved?: true } | { type: 'resource'; kind: ManagedKind })

/** What a step that runs a workflow has to give it. */
export type RunnableWorkflow = {
  /** Null for a workflow that runs without a machine. */
  machineType: WorkflowMachineType | null
  inputs: RunnableInput[]
}

/** An object in a picker of the workflow editor. */
export type WorkflowResource = {
  ref: ManagedRef
  name: string
  /** What tells it from others of the same name, such as its host or its date. */
  detail?: string
  /** When it was made, as an ISO date, where that tells it from others. */
  at?: string
  group?: string
  /** Only for a workflow. */
  runs?: RunnableWorkflow
}

/** What is asked for: the objects of a kind, for a field of a step. */
export type WorkflowResourcesQuery = {
  kind: ManagedKind
  /** The step that they are for. It decides between lists, such as the hosts with Docker and those with machines. */
  uses?: string
  /** The machine that the step names, for what depends on it. */
  machine?: { hostId: string; uuid: string }
}

/** The objects of a kind that the account can read. */
export type WorkflowResources = {
  items: WorkflowResource[]
  /** Why there are none to choose from: the account lacks the right, or the feature is off. */
  unavailable?: 'permission' | 'administrator' | 'feature'
  /** A part could not be read, such as the objects of a host that is away. */
  incomplete?: true
}
