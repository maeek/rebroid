'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { ChecksumFact } from '../../registry/checksum-fact'
import type { ApkLibraryEntry } from '@/shared/contracts/apk-library'

/** What an APK is, who uses it and what its inspection found. */
export const ApkLibraryDetails = ({
  entry,
  besideList = false
}: {
  entry: ApkLibraryEntry
  /** Leaves out what the panel beside the list takes from the columns. */
  besideList?: boolean
}) => {
  const t = useTranslations('applications.apks.library.inspector')
  const tScope = useTranslations('applications.apks.scope')
  const formatters = useFormatters()
  // Backend inspection codes: show the code itself when a new one has no message yet.
  const playServicesText = (value: string) => {
    const key = `playServices.${value}` as 'playServices.unknown'
    return t.has(key) ? t(key) : value
  }
  const evidenceText = (value: string) => {
    const key = `evidence.${value}` as 'evidence.analysis_failed'
    return t.has(key) ? t(key) : value
  }
  const showDevices = entry.sizeBytes !== null && (entry.apps.length > 0 || !besideList)

  return (
    <>
      {showDevices ? (
        <DataGridDetailsSection title={t('devices')}>
          {entry.apps.length ? (
            <ul className='grid min-w-0 gap-1 text-sm [overflow-wrap:anywhere]'>
              {entry.apps.map(app => (
                <li key={app.id}>{app.name}</li>
              ))}
            </ul>
          ) : (
            <p className='text-sm text-foreground-muted'>{t('noDevices')}</p>
          )}
        </DataGridDetailsSection>
      ) : null}
      {entry.sha256 || !besideList ? (
        <DataGridDetailsSection title={t('fileDetails')}>
          <DataGridDetailsFacts>
            {entry.sha256 ? (
              <DataGridDetailsFact label={t('filename')}>{entry.originalName}</DataGridDetailsFact>
            ) : null}
            {entry.packageName && !besideList ? (
              <DataGridDetailsFact label={t('packageName')}>
                <code translate='no'>{entry.packageName}</code>
              </DataGridDetailsFact>
            ) : null}
            {entry.sha256 ? <ChecksumFact value={entry.sha256} /> : null}
            {entry.uploads && !besideList ? (
              <DataGridDetailsFact label={t('uploadRecords')}>{formatters.number(entry.uploads)}</DataGridDetailsFact>
            ) : null}
            {entry.isShared && !besideList ? (
              <DataGridDetailsFact label={t('availability')}>{t('sharedLibrary')}</DataGridDetailsFact>
            ) : null}
            {entry.ownerUserIds.length ? (
              <DataGridDetailsFact label={t('uploaderIds')}>{entry.ownerUserIds.join(', ')}</DataGridDetailsFact>
            ) : null}
          </DataGridDetailsFacts>
        </DataGridDetailsSection>
      ) : null}
      {entry.googlePlayServices || entry.inspectionEvidence.length ? (
        <DataGridDetailsSection title={t('inspection')}>
          <DataGridDetailsFacts>
            {entry.googlePlayServices ? (
              <DataGridDetailsFact label={t('playServicesLabel')}>
                {playServicesText(entry.googlePlayServices)}
              </DataGridDetailsFact>
            ) : null}
            {entry.inspectionEvidence.length ? (
              <DataGridDetailsFact label={t('findings')}>
                <ul className='grid gap-1'>
                  {entry.inspectionEvidence.map(evidence => (
                    <li key={evidence}>{evidenceText(evidence)}</li>
                  ))}
                </ul>
              </DataGridDetailsFact>
            ) : null}
          </DataGridDetailsFacts>
        </DataGridDetailsSection>
      ) : null}
      {entry.rules.length ? (
        <DataGridDetailsSection title={t('activeBlocks')}>
          <DataGridDetailsFacts>
            {entry.rules.map(rule => (
              <DataGridDetailsFact
                key={rule.scope}
                label={tScope(rule.scope)}
              >
                <code
                  translate='no'
                  className='block text-xs/5'
                >
                  {rule.value}
                </code>
                {rule.reason}
              </DataGridDetailsFact>
            ))}
          </DataGridDetailsFacts>
        </DataGridDetailsSection>
      ) : null}
    </>
  )
}
