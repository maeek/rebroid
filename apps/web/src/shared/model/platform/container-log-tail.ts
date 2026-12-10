/** Line counts the container Logs tab offers. The orchestrator caps a read at 1,000 lines. */
export const containerLogTailOptions = [100, 500, 1000] as const

export type ContainerLogTail = (typeof containerLogTailOptions)[number]

export const defaultContainerLogTail: ContainerLogTail = 500

export const readContainerLogTail = (value: unknown): ContainerLogTail =>
  containerLogTailOptions.find(option => option === value) ?? defaultContainerLogTail

/** Time windows for container logs, in seconds. `null` reads the tail without a time limit. */
export const containerLogWindowOptions = [
  { seconds: null, label: 'All time' },
  { seconds: 15 * 60, label: 'Last 15 minutes' },
  { seconds: 60 * 60, label: 'Last hour' },
  { seconds: 24 * 60 * 60, label: 'Last 24 hours' }
] as const

export type ContainerLogWindow = (typeof containerLogWindowOptions)[number]['seconds']

export const readContainerLogWindow = (value: unknown): ContainerLogWindow =>
  containerLogWindowOptions.find(option => option.seconds === value)?.seconds ?? null
