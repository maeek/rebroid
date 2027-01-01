import { metricColors, secondLineDash, type Metric } from '@/shared/ui/metric-colors'
import {
  chartHeight,
  chartWidth,
  historyPaths,
  type HistoryValues,
  type HistoryWindow
} from '@/shared/ui/platform/usage-history/history-model'

export type LiveChartSeries = {
  /** A value that was not measured is null and leaves the line out at its place. */
  values: HistoryValues
  /** What it measures, which decides its colour. */
  metric: Metric
}

/**
 * The last minutes as a line with a soft fill, or as two lines without one, the second dashed. New points enter from
 * the right, like a scrolling monitor, and a time without measurements stays empty.
 */
export const LiveResourceChart = ({
  series,
  max,
  window
}: {
  series: LiveChartSeries[]
  max?: number
  window: HistoryWindow
}) => {
  const ceiling = Math.max(max ?? 0, ...series.flatMap(line => line.values.map(value => value ?? 0)), 1)

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${chartWidth} ${chartHeight}`}
      preserveAspectRatio='none'
      className='h-14 w-full overflow-visible'
    >
      <line
        x1={0}
        x2={chartWidth}
        y1={chartHeight - 0.5}
        y2={chartHeight - 0.5}
        className='stroke-surface-border'
        vectorEffect='non-scaling-stroke'
      />
      {series.map((line, index) => {
        const { line: stroke, area } = historyPaths(window, line.values, ceiling)
        return (
          <g
            key={index}
            className={metricColors[line.metric]}
          >
            {/* Two areas on top of each other would mix into a third colour. */}
            {series.length === 1 ? (
              <path
                d={area}
                className='fill-current opacity-15'
              />
            ) : null}
            <path
              data-testid='live-line'
              d={stroke}
              fill='none'
              className='stroke-current'
              strokeWidth={1.5}
              strokeDasharray={index === 1 ? secondLineDash : undefined}
              strokeLinejoin='round'
              strokeLinecap={index === 1 ? 'butt' : 'round'}
              vectorEffect='non-scaling-stroke'
            />
          </g>
        )
      })}
    </svg>
  )
}
