import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { JobTiles, jobTileSizeClassName } from '../../starters/job-tile'
import { StarterTiles, type OfferedStarter } from '../../starters/starter-tiles'
import { WorkflowTypeList } from './workflow-type-list'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const placeholders = ['one', 'two', 'three', 'four', 'five', 'six']

const LoadingTiles = ({ count }: { count: number }) =>
  placeholders.slice(0, count).map(key => (
    <li
      key={key}
      aria-hidden='true'
    >
      <Skeleton className={cn(jobTileSizeClassName, 'w-full rounded-control')} />
    </li>
  ))

/** The jobs take the larger part, because each has a picture to read. */
const splitClassName = '@[60rem]/begin:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]'

/** How a new workflow begins: with a common job, or empty and for a type of machine or none. */
export const WorkflowTypeChooser = ({
  types,
  starters = [],
  canChangeLimits = false,
  loading = false
}: {
  types: readonly WorkflowMachineType[]
  starters?: readonly OfferedStarter[]
  canChangeLimits?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('automationEditor.chooseType')
  const tStarters = useTranslations('workflowStarters')
  const withJobs = loading || starters.length > 0
  return (
    <StandardPage>
      <PageHeader page='/automations/workflows/new' />
      <PageContent className='@container/begin'>
        <div className={cn('grid items-start gap-x-6 gap-y-10', withJobs && splitClassName)}>
          {withJobs ? (
            <Section
              surface='plain'
              title={tStarters('title')}
              description={tStarters('description')}
            >
              {loading ? (
                <JobTiles label={tStarters('title')}>
                  <LoadingTiles count={placeholders.length} />
                </JobTiles>
              ) : (
                <StarterTiles
                  starters={starters}
                  canChangeLimits={canChangeLimits}
                />
              )}
            </Section>
          ) : null}
          <Section
            surface='plain'
            className='h-full'
            contentClassName='flex-1'
            title={withJobs ? t('startEmpty') : t('title')}
            description={withJobs ? t('title') : t('description')}
          >
            <WorkflowTypeList types={types} />
          </Section>
        </div>
      </PageContent>
    </StandardPage>
  )
}
