'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import {
  containersGridQuery,
  platformAutomaticUpdateInput,
  platformContainerCopyInput,
  platformContainerEditInput,
  platformRemoveInput,
  platformRenameInput,
  platformResourceTarget
} from './action-input'
import { orchestratorPlatformClient, type ContainerChange } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { askDockerHost, readDockerHosts } from './docker-hosts'
import { runAuditedDockerHostAction } from './platform-audit'
import { platformContainersGridResult } from './platform-grid-utils'
import type {
  DockerResourceRef,
  PlatformContainersGridResult,
  PlatformContainersGridQuery
} from '@/shared/contracts/platform'
import type {
  ContainerChanges,
  CopyContainer,
  SetAutomaticUpdate,
  StartContainerEdit
} from '@rebroid/core/contracts/docker'

export const listPlatformContainersGridAction = async (
  requestedQuery: PlatformContainersGridQuery = {}
): Promise<PlatformContainersGridResult> => {
  const query = parseActionInput(containersGridQuery, requestedQuery)
  await requireAdmin()
  const { rows, ...hosts } = await readDockerHosts(async (hostId, signal) =>
    resolveContainerApplicationNames(hostId, await orchestratorPlatformClient.listPlatformContainers(hostId, signal))
  )
  return { ...platformContainersGridResult(rows, query), ...hosts }
}

export const getPlatformContainerAction = async (container: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireAdmin()
  const details = await orchestratorPlatformClient.getPlatformContainer(hostId, id)
  const [named] = await resolveContainerApplicationNames(hostId, [details.container])
  return { ...details, container: named ?? details.container }
}

export const startPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      return runAuditedDockerHostAction({
        action: 'docker.container.start',
        operation: () => orchestratorPlatformClient.startPlatformContainer(hostId, id),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not start container.', logLabel: 'startPlatformContainerAction failed' }
  )

export const stopPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      return runAuditedDockerHostAction({
        action: 'docker.container.stop',
        operation: () => orchestratorPlatformClient.stopPlatformContainer(hostId, id),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not stop container.', logLabel: 'stopPlatformContainerAction failed' }
  )

const changeContainer = (container: DockerResourceRef, change: ContainerChange) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  return runAuditedDockerHostAction({
    action: `docker.container.${change}`,
    operation: () => orchestratorPlatformClient.changePlatformContainer(hostId, id, change),
    resourceType: 'docker_container',
    target: { hostId, id }
  })
}

export const restartPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(() => changeContainer(container, 'restart'), {
    fallbackMessage: 'Could not restart container.',
    logLabel: 'restartPlatformContainerAction failed'
  })

export const killPlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(() => changeContainer(container, 'kill'), {
    fallbackMessage: 'Could not kill container.',
    logLabel: 'killPlatformContainerAction failed'
  })

export const pausePlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(() => changeContainer(container, 'pause'), {
    fallbackMessage: 'Could not pause container.',
    logLabel: 'pausePlatformContainerAction failed'
  })

export const unpausePlatformContainerAction = async (container: DockerResourceRef) =>
  runSafeAction(() => changeContainer(container, 'unpause'), {
    fallbackMessage: 'Could not resume container.',
    logLabel: 'unpausePlatformContainerAction failed'
  })

export const renamePlatformContainerAction = async (container: DockerResourceRef, requestedName: string) =>
  runSafeAction(
    () => {
      const { hostId, id, name } = parseActionInput(platformRenameInput, { ...container, name: requestedName })
      return runAuditedDockerHostAction({
        action: 'docker.container.rename',
        details: { name },
        operation: () => orchestratorPlatformClient.renamePlatformContainer(hostId, id, name),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not rename container.', logLabel: 'renamePlatformContainerAction failed' }
  )

const startPlatformContainerUpdateAction = async (container: DockerResourceRef) =>
  runSafeAction(
    () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      return runAuditedDockerHostAction({
        action: 'docker.container.update',
        operation: () => orchestratorPlatformClient.startContainerUpdate(hostId, id),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not update container.', logLabel: 'startPlatformContainerUpdateAction failed' }
  )

/** Chooses whether the nightly task updates a container. */
export const setContainerAutomaticUpdateAction = async (container: DockerResourceRef, requested: SetAutomaticUpdate) =>
  runSafeAction(
    () => {
      const { hostId, id, ...settings } = parseActionInput(platformAutomaticUpdateInput, { ...requested, ...container })
      return runAuditedDockerHostAction({
        action: 'docker.container.automatic_updates',
        details: settings,
        operation: () => orchestratorPlatformClient.setContainerAutomaticUpdate(hostId, id, settings),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not change automatic updates.', logLabel: 'setContainerAutomaticUpdateAction failed' }
  )

/** Reads what an edit or a copy of a container starts from. */
export const readPlatformContainerSettingsAction = async (container: DockerResourceRef) =>
  runSafeAction(
    async () => {
      const { hostId, id } = parseActionInput(platformResourceTarget, container)
      await requireAdmin()
      return askDockerHost(hostId, () => orchestratorPlatformClient.getContainerSettings(hostId, id))
    },
    {
      fallbackMessage: 'Could not read the container settings.',
      logLabel: 'readPlatformContainerSettingsAction failed'
    }
  )

/** Only names, because the values of variables are often secrets. */
const changedNames = ({ env, ...others }: ContainerChanges) => ({
  settings: Object.entries({ env, ...others }).flatMap(([name, change]) => (change === undefined ? [] : name)),
  ...(env && { variables: Object.keys(env.set), removedVariables: env.remove })
})

/** Starts an edit, whose progress is read like that of an update. */
export const editPlatformContainerAction = async (
  container: DockerResourceRef,
  requested: Omit<StartContainerEdit, 'containerId'>
) =>
  runSafeAction(
    () => {
      const { hostId, id, ...edit } = parseActionInput(platformContainerEditInput, { ...requested, ...container })
      return runAuditedDockerHostAction({
        action: 'docker.container.edit',
        details: { ...changedNames(edit.changes), acceptNewImage: edit.acceptNewImage },
        operation: () => orchestratorPlatformClient.startContainerEdit(hostId, { containerId: id, ...edit }),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not edit container.', logLabel: 'editPlatformContainerAction failed' }
  )

export const copyPlatformContainerAction = async (container: DockerResourceRef, requested: CopyContainer) =>
  runSafeAction(
    () => {
      const { hostId, id, ...copy } = parseActionInput(platformContainerCopyInput, { ...requested, ...container })
      const { name, start, changes, acceptNewImage } = copy
      return runAuditedDockerHostAction({
        action: 'docker.container.copy',
        details: { name, start, ...changedNames(changes), acceptNewImage },
        operation: () => orchestratorPlatformClient.copyContainer(hostId, id, copy),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not copy container.', logLabel: 'copyPlatformContainerAction failed' }
  )

export const removePlatformContainerAction = async (container: DockerResourceRef, requestedForce = false) =>
  runSafeAction(
    () => {
      const { hostId, id, force } = parseActionInput(platformRemoveInput, {
        ...container,
        force: requestedForce
      })
      return runAuditedDockerHostAction({
        action: 'docker.container.remove',
        details: { force },
        operation: () => orchestratorPlatformClient.removePlatformContainer(hostId, id, force),
        resourceType: 'docker_container',
        target: { hostId, id }
      })
    },
    { fallbackMessage: 'Could not remove container.', logLabel: 'removePlatformContainerAction failed' }
  )

export const startPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, startPlatformContainerAction)

export const stopPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, stopPlatformContainerAction)

export const restartPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, restartPlatformContainerAction)

export const startPlatformContainerUpdatesAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, startPlatformContainerUpdateAction)

export const removePlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, container => removePlatformContainerAction(container))
