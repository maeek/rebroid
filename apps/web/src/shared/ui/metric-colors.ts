/**
 * The colour of what a graph measures, the same on every page. Text colour classes: a line, its fill and its key use
 * `currentColor`. Disk use and disk reads share one, and never show together.
 */
export const metricColors = {
  cpu: 'text-metric-cpu',
  memory: 'text-metric-memory',
  load: 'text-metric-load',
  disk: 'text-metric-disk',
  diskWrite: 'text-metric-disk-write',
  networkIn: 'text-metric-network-in',
  networkOut: 'text-metric-network-out',
  /** Only its temperature is known, drawn beside that of the CPU. */
  gpu: 'text-foreground-muted'
} as const

export type Metric = keyof typeof metricColors

/** The dashes of the second line in a graph, so that color alone never tells two lines apart. */
export const secondLineDash = '5 3'
