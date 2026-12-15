'use client'

import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'

const rebroidLabelPrefix = 'com.rebroid.'

const labelCount = (count: number) => `${count} ${count === 1 ? 'label' : 'labels'}`

export const PlatformLabelsSection = ({
  labels,
  loading = false,
  resource = 'resource'
}: {
  labels: Record<string, string>
  loading?: boolean
  resource?: 'container' | 'image' | 'network' | 'volume' | 'resource'
}) => {
  const entries = Object.entries(labels)
  const own = entries.filter(([label]) => label.startsWith(rebroidLabelPrefix))
  const other = entries.filter(([label]) => !label.startsWith(rebroidLabelPrefix))

  return (
    <PlatformDetailPanel
      title='Labels'
      phoneOpen={false}
      summary={loading ? undefined : labelCount(entries.length)}
    >
      {loading ? (
        <DetailFields
          loading
          fields={Array.from({ length: 4 }, (_, index) => ({ label: `Label ${index}`, value: null }))}
        />
      ) : null}
      {!loading && entries.length === 0 ? <p className='text-sm text-foreground-muted'>No labels assigned.</p> : null}
      {!loading && other.length ? (
        <DetailFields
          fields={other.map(([label, value]) => ({ label, value: value || 'Empty', copyValue: value || undefined }))}
        />
      ) : null}
      {!loading && own.length ? (
        <Disclosure className='rounded-control border border-surface-border/60'>
          <DisclosureSummary className='touch-control flex items-center justify-between gap-3 rounded-control px-3 py-2 text-sm text-foreground-muted hover:text-foreground'>
            <span>
              {labelCount(own.length)} Rebroid uses to track this {resource}
            </span>
            <DisclosureChevron />
          </DisclosureSummary>
          <dl className='grid gap-1 border-t border-surface-border/60 px-3 py-2 font-mono text-xs/5 touch:text-sm/5'>
            {own.map(([label, value]) => (
              <div
                key={label}
                className='flex min-w-0 flex-wrap gap-x-2 [overflow-wrap:anywhere]'
              >
                <dt className='text-foreground-muted'>{label}</dt>
                <dd>= {value}</dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
    </PlatformDetailPanel>
  )
}
