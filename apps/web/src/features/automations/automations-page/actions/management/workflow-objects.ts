import { useContext, useMemo } from 'react'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import {
  managedKindTargets,
  type ManagedKind,
  type ManagedRef,
  type ManagementAction
} from '@rebroid/core/automation/management/action'
import { runTargetOutput } from '@rebroid/core/automation/metadata'
import { useTranslations } from 'next-intl'
import { useAskAtRun } from '../../steps/shared/ask-at-run-context'
import { WorkflowMachineTypeContext } from '../../steps/shared/workflow-machine-type'
import { isRecord, type Values } from './management-schema'
import type { AutomationStepReferenceOption } from '../../steps/value-ref/automation-value-ref-constants'
import type { ResourceOption } from '@/shared/ui/resource-picker/resource-picker'

/** Names the machine that the workflow runs on, in a field of a step. */
export const thisMachine = { $ref: { source: 'runContext' as const, key: runTargetOutput.key } }

export const isThisMachine = (value: unknown) =>
  isRecord(value) &&
  isRecord(value.$ref) &&
  value.$ref.source === thisMachine.$ref.source &&
  value.$ref.key === thisMachine.$ref.key

/** The objects of some kinds that the workflow has at hand: its machine, its inputs, and what earlier steps found. */
export const useWorkflowObjects = (
  kind: ManagedKind,
  stepOptions: readonly AutomationStepReferenceOption[],
  /** A wrong pick would delete something, so an object is never picked at the start there. */
  losesData: boolean
) => {
  const t = useTranslations('managementSteps.resource')
  const machineType = useContext(WorkflowMachineTypeContext)
  const { inputs } = useAskAtRun(kind)
  return useMemo(() => {
    const outputs = stepOptions.flatMap(step =>
      step.outputs.map(output => ({
        output,
        option: {
          value: { $ref: { source: 'stepOutput' as const, stepId: step.id, outputKey: output.key } },
          label: output.label,
          detail: t('result', { step: step.label })
        }
      }))
    )
    const single: ResourceOption[] = [
      ...(machineType && managedKindTargets[kind] === machineTypeTargets[machineType]
        ? [{ value: thisMachine, label: t('thisMachine') }]
        : []),
      ...(losesData ? [] : inputs).map(({ key }) => ({ value: { $input: key }, label: key, detail: t('input') })),
      ...outputs
        .filter(
          ({ output }) =>
            (output.type === 'resource' && output.kind === kind) ||
            // The entry of a list that is written in the workflow. What it names is only known when it runs.
            (output.type === 'unknown' && output.key === 'item')
        )
        .map(({ option }) => option)
    ]
    const lists: ResourceOption[] = outputs
      .filter(({ output }) => output.type === 'array' && output.kind === kind)
      .map(({ option }) => option)
    return { single, lists }
  }, [inputs, kind, losesData, machineType, stepOptions, t])
}

const hostOfRef = (kind: ManagedKind, value: unknown) => {
  if (!isRecord(value)) return undefined
  const host = kind === 'host' ? value.id : value.hostId
  return typeof host === 'string' ? host : undefined
}

/** The host that the other fields of the step already say, which narrows the lists of what stands on a host. */
export const hostOfStep = (fields: ManagementAction['fields'], values: Values, except?: string) => {
  for (const [key, field] of Object.entries(fields)) {
    if (key === except || field.type !== 'resource') continue
    const host = hostOfRef(field.kind, values[key])
    if (host) return host
  }
  return undefined
}

/** The virtual machine that the step names, for lists that depend on it. */
export const machineOfStep = (values: Values) => {
  const { machine } = values
  return isRecord(machine) && typeof machine.hostId === 'string' && typeof machine.uuid === 'string'
    ? { hostId: machine.hostId, uuid: machine.uuid }
    : undefined
}

export const idOfRef = (ref: ManagedRef | undefined) => (ref && 'id' in ref ? ref.id : undefined)
