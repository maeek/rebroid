'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFormatters } from '@/lib/use-formatters'
import { pagePath, withQuery } from '@/shared/navigation/path'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { ChecksumFact } from '../registry/checksum-fact'
import type { ApkChoice } from '@/shared/contracts/apk-library'

/** What an APK of the library is, and the way to a device with it. */
export const CatalogApkDetails = ({
  apk,
  canCreate,
  besideList = false
}: {
  apk: ApkChoice
  canCreate: boolean
  /** Leaves out what the panel beside the list takes from the columns. */
  besideList?: boolean
}) => {
  const t = useTranslations('applications.apks.catalog')
  const formatters = useFormatters()
  return (
    <>
      <DataGridDetailsSection title={t('details.title')}>
        <DataGridDetailsFacts>
          {besideList ? null : (
            <>
              <DataGridDetailsFact label={t('details.filename')}>{apk.originalName}</DataGridDetailsFact>
              {apk.packageName ? (
                <DataGridDetailsFact label={t('details.package')}>
                  <code translate='no'>{apk.packageName}</code>
                </DataGridDetailsFact>
              ) : null}
              <DataGridDetailsFact label={t('details.size')}>{formatters.bytes(apk.sizeBytes)}</DataGridDetailsFact>
            </>
          )}
          <ChecksumFact value={apk.sha256} />
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
      {canCreate ? (
        <Button
          asChild
          className='justify-self-start'
        >
          <Link href={withQuery(pagePath('/machines/new/android'), { apk: apk.id })}>{t('createWithApk')}</Link>
        </Button>
      ) : null}
    </>
  )
}
