import { cn } from '@/lib/utils'

export type LiveChartSeries = {
  /** A value that was not measured is null and leaves the line out at its place. */
  values: (number | null)[]
  /** Text colour class; the line and its fill use `currentColor`. */
  className: string
}

const width = 240
const height = 56

const pathFor = (values: LiveChartSeries['values'], max: number, slots: number) => {
  const step = slots > 1 ? width / (slots - 1) : width
  const offset = (slots - values.length) * step
  return values.flatMap((value, index) => {
    if (value === null) return []
    const x = offset + index * step
    const y = height - (Math.min(value, max) / max) * (height - 2) - 1
    return [[x, y] as const]
  })
}

/** A sampled line with a soft fill. New points enter from the right, like a scrolling monitor. */
export const LiveResourceChart = ({
  series,
  max,
  slots
}: {
  series: LiveChartSeries[]
  max?: number
  slots: number
}) => {
  const ceiling = Math.max(max ?? 0, ...series.flatMap(line => line.values.map(value => value ?? 0)), 1)

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio='none'
      className='h-14 w-full overflow-visible'
    >
      <line
        x1={0}
        x2={width}
        y1={height - 0.5}
        y2={height - 0.5}
        className='stroke-surface-border'
        vectorEffect='non-scaling-stroke'
      />
      {series.map((line, index) => {
        const points = pathFor(line.values, ceiling, slots)
        if (points.length < 2) return null
        const stroke = points.map(([x, y], point) => `${point ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
        const [first, last] = [points[0][0].toFixed(1), points[points.length - 1][0].toFixed(1)]
        const area = `${stroke} L${last} ${height} L${first} ${height} Z`
        return (
          <g
            key={index}
            className={cn(line.className)}
          >
            <path
              d={area}
              className='fill-current opacity-15'
            />
            <path
              d={stroke}
              fill='none'
              className='stroke-current'
              strokeWidth={1.5}
              strokeLinejoin='round'
              vectorEffect='non-scaling-stroke'
            />
          </g>
        )
      })}
    </svg>
  )
}
