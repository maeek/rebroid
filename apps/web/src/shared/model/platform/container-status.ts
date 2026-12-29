/** Docker's label for the Compose project a container belongs to. */
const composeProjectLabel = 'com.docker.compose.project'

export const containerProject = ({ labels }: { labels: Record<string, string> }) => labels[composeProjectLabel] || null

const unitSeconds: Record<string, number> = {
  second: 1,
  minute: 60,
  hour: 3_600,
  day: 86_400,
  week: 604_800,
  month: 2_592_000,
  year: 31_536_000
}

export type ContainerHealth = 'healthy' | 'unhealthy' | 'starting'

const readHealth = (status: string): ContainerHealth | null => {
  if (status.includes('(unhealthy)')) return 'unhealthy'
  if (status.includes('(healthy)')) return 'healthy'
  return status.includes('(health: starting)') ? 'starting' : null
}

/**
 * What Docker's own sentence says, such as "Up 3 hours (healthy)" or "Exited (0) 2 days ago". Docker rounds the time,
 * so it is only as exact as the sentence.
 */
export const readContainerStatus = (status: string) => {
  const age = /(?:About an? |(\d+) )(second|minute|hour|day|week|month|year)s?/.exec(status)
  const exitCode = /^Exited \((\d+)\)/.exec(status)
  let seconds: number | null = null
  if (age) seconds = Number(age[1] ?? 1) * unitSeconds[age[2]]
  else if (status.includes('Less than a second')) seconds = 0
  return { health: readHealth(status), seconds, exitCode: exitCode ? Number(exitCode[1]) : null }
}
