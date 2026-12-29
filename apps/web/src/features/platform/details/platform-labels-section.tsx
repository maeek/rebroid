'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { isSecretVariable } from '@/shared/model/secret-values'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { ShowSecretsSwitch, variableField } from '@/shared/ui/masked-value/masked-value'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'

const rebroidLabelPrefix = 'com.rebroid.'

export const PlatformLabelsSection = ({
  labels,
  loading = false,
  resource = 'resource'
}: {
  labels: Record<string, string>
  loading?: boolean
  resource?: 'container' | 'image' | 'network' | 'volume' | 'resource'
}) => {
  const t = useTranslations('platformDetails.labels')
  const [secretsShown, setSecretsShown] = useState(false)
  const entries = Object.entries(labels)
  const own = entries.filter(([label]) => label.startsWith(rebroidLabelPrefix))
  const other = entries.filter(([label]) => !label.startsWith(rebroidLabelPrefix))

  return (
    <PlatformDetailPanel
      title={t('title')}
      phoneOpen={false}
      summary={loading ? undefined : t('count', { count: entries.length })}
      actions={
        other.some(([label, value]) => isSecretVariable(label, value)) ? (
          <ShowSecretsSwitch
            shown={secretsShown}
            onShownChange={setSecretsShown}
          />
        ) : undefined
      }
    >
      {loading ? (
        <DetailFields
          loading
          fields={loadingDetailFields(4)}
        />
      ) : null}
      {!loading && entries.length === 0 ? <p className='text-sm text-foreground-muted'>{t('empty')}</p> : null}
      {!loading && other.length ? (
        <DetailFields
          fields={other.map(([label, value]) => ({
            ...variableField({ name: label, value, shown: secretsShown, empty: t('emptyValue') }),
            code: false,
            fullWidth: false
          }))}
        />
      ) : null}
      {!loading && own.length ? (
        <Disclosure className='rounded-control border border-surface-border/60'>
          <DisclosureSummary className='touch-control flex items-center justify-between gap-3 rounded-control px-3 py-2 text-sm text-foreground-muted hover:text-foreground'>
            <span>{t('rebroidLabels', { count: own.length, resource })}</span>
            <DisclosureChevron />
          </DisclosureSummary>
          <dl className='grid gap-1 border-t border-surface-border/60 px-3 py-2 font-mono text-xs/5 touch:text-sm/5'>
            {own.map(([label, value]) => (
              <div
                key={label}
                className='flex min-w-0 flex-wrap gap-x-2 [overflow-wrap:anywhere]'
              >
                <dt className='text-foreground-muted'>{label}</dt>
                <dd>{`= ${value}`}</dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
    </PlatformDetailPanel>
  )
}
