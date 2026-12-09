/** Line counts the container Logs tab offers. The orchestrator caps a read at 1,000 lines. */
export const containerLogTailOptions = [100, 500, 1000] as const

export type ContainerLogTail = (typeof containerLogTailOptions)[number]

export const defaultContainerLogTail: ContainerLogTail = 500

export const readContainerLogTail = (value: unknown): ContainerLogTail =>
  containerLogTailOptions.find(option => option === value) ?? defaultContainerLogTail
