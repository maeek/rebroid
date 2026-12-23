import type { ReactNode } from 'react'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import {
  runMachine,
  targetMachine,
  workflowMachineKey,
  workflowTargetKey
} from '@/shared/model/workflows/workflow-machine'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { Route } from 'next'

type KindView<Machine> = {
  /** The machine's page, or the run in its Workflows tab where the kind has one. */
  href: (machine: Machine, runId?: string) => Route
  /** Drawn beside the name in a list to choose from. A managed device has none. */
  artwork: ((machine: Machine) => ReactNode) | null
}

const kindViews: {
  [Kind in WorkflowMachine['kind']]: KindView<Extract<WorkflowMachineRef, { kind: Kind }> & { icon?: string | null }>
} = {
  managed: {
    href: ({ id }, runId) => (runId ? appResourceHref(id, 'workflows', { run: runId }) : appResourceHref(id)),
    artwork: null
  },
  external: { href: ({ id }) => externalDeviceHref(id), artwork: () => <ExternalDeviceArtwork /> },
  'virtual-machine': {
    href: ({ hostId, id }) => virtualMachineHref(hostId, id),
    artwork: ({ icon }) => (
      <MachineIconTile
        icon={icon}
        compact
      />
    )
  }
}

const viewOf = (machine: WorkflowMachineRef) => kindViews[machine.kind] as KindView<WorkflowMachineRef>

export const workflowMachineHref = (machine: WorkflowMachineRef, runId?: string) => viewOf(machine).href(machine, runId)

export const workflowMachineArtwork = (machine: WorkflowMachineRef) => {
  const { artwork } = viewOf(machine)
  return artwork ? () => artwork(machine) : undefined
}

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId'>

/** Names and links the machine of a run, by its id once the account cannot see it. */
export function RunMachineLink({
  run,
  machines,
  fallback
}: {
  run: RunTarget
  machines: ReadonlyMap<string, WorkflowMachine>
  fallback?: string
}) {
  const machine = runMachine(run)
  return (
    <ResourceLink href={workflowMachineHref(machine)}>
      {machines.get(workflowMachineKey(machine))?.name ?? fallback ?? run.targetDeviceId}
    </ResourceLink>
  )
}

/** Names and links the machine of a schedule, by its id once the account cannot see it. */
export function TargetMachineLink({
  target,
  machines,
  className
}: {
  target: WorkflowTargetRef
  /** By `workflowTargetKey`. */
  machines: ReadonlyMap<string, WorkflowMachine>
  className?: string
}) {
  const machine = machines.get(workflowTargetKey(target))
  const ref = machine ?? targetMachine(target)
  const name = machine?.name ?? ref.id
  return (
    <ResourceLink
      href={workflowMachineHref(ref)}
      className={className}
      title={name}
    >
      {name}
    </ResourceLink>
  )
}
