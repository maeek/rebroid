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
  if (readError)
    return (
      <StateView
        kind='unavailable'
        scope='grid'
        artworkSize='page'
        headingLevel={2}
        title='Could not refresh APKs'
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
