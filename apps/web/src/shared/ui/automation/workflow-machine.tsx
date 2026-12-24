import type { ReactNode } from 'react'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import {
  machineOfRun,
  runMachine,
  workflowTargetId,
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
  [Kind in WorkflowMachineRef['kind']]: KindView<Extract<WorkflowMachineRef, { kind: Kind }> & { icon?: string | null }>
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
  },
  container: {
    href: ({ id, containerId }) => containerResourceHref({ hostId: localDockerHostId, id: containerId ?? id }),
    artwork: null
  }
}

const viewOf = (machine: WorkflowMachineRef) => kindViews[machine.kind] as KindView<WorkflowMachineRef>

export const workflowMachineHref = (machine: WorkflowMachineRef, runId?: string) => viewOf(machine).href(machine, runId)

export const workflowMachineArtwork = (machine: WorkflowMachineRef) => {
  const { artwork } = viewOf(machine)
  return artwork ? () => artwork(machine) : undefined
}

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId' | 'targetContainerId'>

/**
 * Names and links the machine of a run, by its id once the account cannot see it. A container is only named then:
 * its page is for administrators, and is gone with it.
 */
export function RunMachineLink({
  run,
  machines,
  fallback
}: {
  run: RunTarget
  machines: ReadonlyMap<string, WorkflowMachine>
  fallback?: string
}) {
  const machine = machineOfRun(machines, run)
  if (!machine && run.targetKind === 'container')
    return (
      <span
        className='truncate'
        title={run.targetDeviceId}
      >
        {run.targetDeviceId}
      </span>
    )
  return (
    <ResourceLink href={workflowMachineHref(runMachine(run))}>
      {machine?.name ?? fallback ?? run.targetDeviceId}
    </ResourceLink>
  )
}

/** Names and links the machine of a schedule. One that is gone or not visible has no page, so it is only its id. */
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
  if (!machine) {
    const id = workflowTargetId(target)
    return (
      <span
        className={className}
        title={id}
      >
        {id}
      </span>
    )
  }
  return (
    <ResourceLink
      href={workflowMachineHref(machine)}
      className={className}
      title={machine.name}
    >
      {machine.name}
    </ResourceLink>
  )
}
