import type { Follow, FollowState } from '../operation'

/** How steps follow the work of operations that answer before it is done. */

type Fields = Readonly<Record<string, unknown>>

const fieldsOf = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {})
const textOf = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)
const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined)

const percent = (done: unknown, total: unknown) => {
  const [part, whole] = [numberOf(done), numberOf(total)]
  return part === undefined || !whole ? undefined : Math.min(100, Math.round((100 * part) / whole))
}

const working = (progress?: number): FollowState => ({
  done: false,
  ...(progress !== undefined && { progress })
})
const ended: FollowState = { done: true }
const failed = (reason: string): FollowState => ({ done: true, failed: reason })

const ownParams: Follow['params'] = (_, sent) => ({ ...sent })
const idOfAnswer: Follow['params'] = answer => ({ id: String(fieldsOf(answer).id) })

const device = (value: unknown) => {
  const { currentStatus, lifecycleStage, message } = fieldsOf(fieldsOf(value).status)
  return { status: currentStatus, stage: lifecycleStage, message: textOf(message) }
}

const deviceRuns = (params: Follow['params']): Follow => ({
  read: 'android.get',
  params,
  state: value => {
    if (value === undefined) return failed('The device was deleted.')
    const { status, stage, message } = device(value)
    if (status === 'running' && stage === 'ready') return ended
    if (status === 'error') return failed(message ?? 'The device did not start.')
    return status === 'stopped' ? failed('The device was stopped.') : working()
  }
})

/** The device that an operation made. */
export const newDeviceRuns = deviceRuns(idOfAnswer)
export const sameDeviceRuns = deviceRuns(ownParams)

export const deviceStops: Follow = {
  read: 'android.get',
  params: ownParams,
  state: value => {
    const { status, stage, message } = device(value)
    // A device is called stopped from the moment that it begins to stop, and takes no other action until the end.
    if (value === undefined || (status === 'stopped' && stage !== 'stopping')) return ended
    const hasFailed = (status === 'error' && stage !== 'stopping') || (status === 'running' && stage === 'ready')
    return hasFailed ? failed(message ?? 'The device did not stop.') : working()
  }
}

export const deviceIsGone: Follow = {
  read: 'android.get',
  params: ownParams,
  withoutOutputs: true,
  state: value => {
    const { status, message } = device(value)
    if (value === undefined || status === 'removed') return ended
    return status === 'error' ? failed(message ?? 'The device could not be deleted.') : working()
  }
}

const workspaceRuns = (params: Follow['params']): Follow => ({
  read: 'workspace.get',
  params,
  state: value => {
    if (value === undefined) return failed('The container was deleted.')
    const { state, problem, pull } = fieldsOf(value)
    if (state === 'running') return ended
    if (state === 'stopped') return failed(textOf(problem) ?? 'The container did not start.')
    const { layersDone, layersTotal } = fieldsOf(pull)
    return working(percent(layersDone, layersTotal))
  }
})

export const newWorkspaceRuns = workspaceRuns(answer => ({
  id: String(fieldsOf(fieldsOf(answer).target).id)
}))
export const sameWorkspaceRuns = workspaceRuns(ownParams)

export const workspaceStops: Follow = {
  read: 'workspace.get',
  params: ownParams,
  state: value => (value === undefined || fieldsOf(value).state === 'stopped' ? ended : working())
}

export const workspaceIsGone: Follow = {
  read: 'workspace.get',
  params: ownParams,
  withoutOutputs: true,
  state: value => (value === undefined ? ended : working())
}

/** An update puts the old container back when the new one does not become healthy, which is no success. */
export const containerJob: Follow = {
  read: 'docker.getContainerJob',
  params: (answer, { hostId }) => ({ hostId, jobId: String(fieldsOf(answer).id) }),
  state: value => {
    const { phase, message } = fieldsOf(value)
    if (value === undefined) return failed('The job is not known any more.')
    if (phase === 'updated' || phase === 'unchanged') return ended
    if (phase === 'restored') return failed(textOf(message) ?? 'The new container failed, so the old one runs again.')
    return phase === 'failed' ? failed(textOf(message) ?? 'The container was not replaced.') : working()
  }
}

export const imagePull: Follow = {
  read: 'docker.getImagePull',
  params: answer => ({ jobId: String(fieldsOf(answer).id) }),
  state: value => {
    const { phase } = fieldsOf(value)
    if (phase === 'pulled') return ended
    return value === undefined || phase === 'failed' ? failed('The image could not be pulled.') : working()
  }
}

export const dockerCleanUp: Follow = {
  read: 'docker.getCleanUp',
  params: () => ({}),
  state: value => {
    const { state } = fieldsOf(value)
    if (state === 'running') return working()
    return state === 'failed' ? failed('The clean-up failed before it removed everything.') : ended
  }
}

export const backupJob: Follow = {
  read: 'backup.getJob',
  params: idOfAnswer,
  state: value => {
    const { status, error, bytesWritten, estimatedBytes } = fieldsOf(value)
    if (status === 'completed') return ended
    if (value === undefined || status === 'failed') return failed(textOf(error) ?? 'The backup failed.')
    return status === 'cancelled' ? failed('The backup was cancelled.') : working(percent(bytesWritten, estimatedBytes))
  }
}

export const imageBuild: Follow = {
  read: 'imageBuild.get',
  params: idOfAnswer,
  state: value => {
    const { status, error } = fieldsOf(value)
    if (status === 'succeeded') return ended
    if (value === undefined || status === 'failed') return failed(textOf(error) ?? 'The image could not be built.')
    return status === 'cancelled' ? failed('The build was cancelled.') : working()
  }
}

/** libvirt forgets a job once it is done, so no job is a finished one. */
export const machineBackup: Follow = {
  read: 'vm.getStorage',
  params: ownParams,
  withoutOutputs: true,
  state: value => {
    const { type, diskProcessedBytes, diskTotalBytes } = fieldsOf(fieldsOf(value).job)
    if (type === 'failed') return failed('The backup failed.')
    if (type === 'cancelled') return failed('The backup was cancelled.')
    return type === 'bounded' || type === 'unbounded' ? working(percent(diskProcessedBytes, diskTotalBytes)) : ended
  }
}
