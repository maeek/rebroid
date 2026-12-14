export const isContainerRunning = (container: { state?: string } | null | undefined) => container?.state === 'running'
