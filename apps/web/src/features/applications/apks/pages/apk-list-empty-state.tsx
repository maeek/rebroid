import { useTranslations } from 'next-intl'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'

export const ApkListEmptyState = ({
  title,
  description,
  readError,
  retry
}: {
  title: string
  description: string
  retry?: StateViewAction
  readError?: string
}) => {
  const t = useTranslations('applications.apks')
  if (readError)
    return (
      <StateView
        kind='unavailable'
        scope='grid'
        artworkSize='page'
        headingLevel={2}
        title={t('refreshFailed')}
        description={readError}
        actions={retry && [retry]}
      />
    )
  return (
    <DataGridEmptyState
      artwork='package'
      artworkSize='page'
      headingLevel={2}
      title={title}
      description={description}
    />
  )
}
