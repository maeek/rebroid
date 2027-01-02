import type { ReactNode } from 'react'
import { targetIdOf } from '@rebroid/core/automation/stored-target'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { machineOfRun, runMachine, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { ResourceLink } from '@/shared/ui/resource-link'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { MachineColorSource } from '@/shared/ui/machine-icon/machine-color'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import type { Route } from 'next'

type KindView<Machine> = {
  /** The machine's page, or the run in its Workflows tab where the kind has one. */
  href: (machine: Machine, runId?: string) => Route
  /** Drawn beside the name in a list to choose from. A managed device has none. */
  artwork: ((machine: Machine) => ReactNode) | null
}

/** What the picture of a machine takes from its record, where the caller has more than its address. */
type Picture = MachineColorSource & { icon?: string | null; imageId?: string }

const kindViews: {
  [Kind in WorkflowMachineRef['kind']]: KindView<Extract<WorkflowMachineRef, { kind: Kind }> & Picture>
} = {
  managed: {
    href: ({ id }, runId) => (runId ? appResourceHref(id, 'workflows', { run: runId }) : appResourceHref(id)),
    artwork: null
  },
  external: { href: ({ id }) => externalDeviceHref(id), artwork: () => <ExternalDeviceArtwork /> },
  'virtual-machine': {
    href: ({ hostId, id }) => virtualMachineHref(hostId, id),
    artwork: ({ icon, name, color }) => (
      <MachineIconTile
        icon={icon}
        name={name}
        color={color}
        compact
      />
    )
  },
  'container-workspace': {
    href: ({ id }) => containerWorkspaceHref(id),
    // A machine that was only named, not read, has no image. It gets the general icon.
    artwork: ({ imageId = '', name, color }) => (
      <WorkspaceIconTile
        imageId={imageId}
        name={name}
        color={color}
        compact
      />
    )
  },
  container: {
    href: ({ hostId = localDockerHostId, id, containerId }) => containerResourceHref({ hostId, id: containerId ?? id }),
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

const NoMachine = ({ className }: { className?: string }) => {
  const t = useTranslations('sharedUi.machineType')
  return <span className={cn('text-foreground-muted', className)}>{t('name', { type: 'none' })}</span>
}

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
  const ref = runMachine(run)
  if (!ref) return <NoMachine className='truncate' />
  const machine = machineOfRun(machines, run)
  if (!machine && run.targetKind === 'container') return <span className='truncate'>{run.targetDeviceId}</span>
  return (
    <ResourceLink
      href={workflowMachineHref(ref)}
      className='truncate'
    >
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
  target: WorkflowTargetRef | undefined
  /** By `workflowTargetKey`. */
  machines: ReadonlyMap<string, WorkflowMachine>
  className?: string
}) {
  if (!target) return <NoMachine className={className} />
  const machine = machines.get(workflowTargetKey(target))
  if (!machine) {
    return <span className={className}>{targetIdOf(target)}</span>
  }
  return (
    <ResourceLink
      href={workflowMachineHref(machine)}
      className={className}
    >
      {machine.name}
    </ResourceLink>
  )
}
