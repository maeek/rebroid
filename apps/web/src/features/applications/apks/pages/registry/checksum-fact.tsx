'use client'

import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { DataGridDetailsFact } from '@/shared/ui/data-grid/data-grid-details'

const label = 'SHA-256'

/** The checksum of an APK, which people compare with one from elsewhere. */
export const ChecksumFact = ({ value }: { value: string }) => {
  const t = useTranslations('sharedUi.detailFields')
  return (
    <DataGridDetailsFact label={label}>
      <span className='flex min-w-0 items-start gap-1'>
        <code
          translate='no'
          className='min-w-0 flex-1 text-xs/5'
        >
          {value}
        </code>
        <CopyButton
          iconOnly
          aria-label={t('copy', { label })}
          value={value}
          className='-my-0.5 size-6 text-foreground-muted [&_svg]:size-3.5'
        />
      </span>
    </DataGridDetailsFact>
  )
}
