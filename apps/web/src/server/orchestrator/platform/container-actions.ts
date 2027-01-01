'use server'

import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import {
  platformContainerCopyInput,
  platformContainerEditInput,
  platformRemoveInput,
  platformRenameInput,
  platformResourceTarget
} from './action-input'
import { orchestratorPlatformClient as client } from './client'
import { resolveContainerApplicationNames } from './container-application-names'
import { askDockerHost } from './docker-hosts'
import { dockerHostAction } from './platform-audit'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type { ContainerChanges } from '@rebroid/core/contracts/docker'

export const getPlatformContainerAction = async (container: DockerResourceRef) => {
  const { hostId, id } = parseActionInput(platformResourceTarget, container)
  await requireActingAdmin()
  const details = await client.getPlatformContainer(hostId, id)
  const [named] = await resolveContainerApplicationNames(hostId, [details.container])
  return { ...details, container: named ?? details.container }
}

export const startPlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not start container.',
  action: 'docker.container.start',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.startPlatformContainer(hostId, id)
})

export const stopPlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not stop container.',
  action: 'docker.container.stop',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.stopPlatformContainer(hostId, id)
})

export const restartPlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not restart container.',
  action: 'docker.container.restart',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.changePlatformContainer(hostId, id, 'restart')
})

export const killPlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not kill container.',
  action: 'docker.container.kill',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.changePlatformContainer(hostId, id, 'kill')
})

export const pausePlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not pause container.',
  action: 'docker.container.pause',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.changePlatformContainer(hostId, id, 'pause')
})

export const unpausePlatformContainerAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not resume container.',
  action: 'docker.container.unpause',
  resourceType: 'docker_container',
  operation: ({ hostId, id }) => client.changePlatformContainer(hostId, id, 'unpause')
})

export const renamePlatformContainerAction = dockerHostAction({
  input: platformRenameInput,
  failure: 'Could not rename container.',
  action: 'docker.container.rename',
  resourceType: 'docker_container',
  details: ({ name }) => ({ name }),
  operation: ({ hostId, id, name }) => client.renamePlatformContainer(hostId, id, name)
})

const startPlatformContainerUpdateAction = dockerHostAction({
  input: platformResourceTarget,
  failure: 'Could not update container.',
  action: 'docker.container.update',
  resourceType: 'docker_container',
  operation: ({ hostId, id }, adminId) => client.startContainerUpdate(hostId, id, adminId)
})

/** Reads what an edit or a copy of a container starts from. */
export const readPlatformContainerSettingsAction = serverAction({
  access: () => requireActingAdmin(),
  input: platformResourceTarget,
  failure: 'Could not read the container settings.',
  run: ({ hostId, id }) => askDockerHost(hostId, () => client.getContainerSettings(hostId, id))
})

/** Only names, because the values of variables are often secrets. */
const changedNames = ({ env, ...others }: ContainerChanges) => ({
  settings: Object.entries({ env, ...others }).flatMap(([name, change]) => (change === undefined ? [] : name)),
  ...(env && { variables: Object.keys(env.set), removedVariables: env.remove })
})

/** Starts an edit, whose progress is read like that of an update. */
export const editPlatformContainerAction = dockerHostAction({
  input: platformContainerEditInput,
  failure: 'Could not edit container.',
  action: 'docker.container.edit',
  resourceType: 'docker_container',
  details: ({ changes, acceptNewImage }) => ({ ...changedNames(changes), acceptNewImage }),
  operation: ({ hostId, id, ...edit }) => client.startContainerEdit(hostId, { containerId: id, ...edit })
})

export const copyPlatformContainerAction = dockerHostAction({
  input: platformContainerCopyInput,
  failure: 'Could not copy container.',
  action: 'docker.container.copy',
  resourceType: 'docker_container',
  details: ({ name, start, changes, acceptNewImage }) => ({
    name,
    start,
    ...changedNames(changes),
    acceptNewImage
  }),
  operation: ({ hostId, id, ...copy }) => client.copyContainer(hostId, id, copy)
})

export const removePlatformContainerAction = dockerHostAction({
  input: platformRemoveInput,
  failure: 'Could not remove container.',
  action: 'docker.container.remove',
  resourceType: 'docker_container',
  details: ({ force }) => ({ force }),
  operation: ({ hostId, id, force }) => client.removePlatformContainer(hostId, id, force)
})

export const startPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, startPlatformContainerAction)

export const stopPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, stopPlatformContainerAction)

export const restartPlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, restartPlatformContainerAction)

export const startPlatformContainerUpdatesAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, startPlatformContainerUpdateAction)

export const removePlatformContainersAction = async (containers: DockerResourceRef[]) =>
  runBulk(containers, removePlatformContainerAction)
