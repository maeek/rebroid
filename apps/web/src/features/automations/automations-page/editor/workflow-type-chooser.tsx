import {
  IconAppWindow,
  IconBrandDocker,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconServerOff,
  type Icon
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { JobTile, JobTiles } from '../../starters/job-tile'
import { StarterTiles, type OfferedStarter } from '../../starters/starter-tiles'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const typeIcons: Record<WorkflowMachineType, Icon> = {
  android: IconDeviceMobile,
  'virtual-machine': IconDeviceDesktop,
  'container-workspace': IconAppWindow,
  docker: IconBrandDocker
}

const placeholders = ['one', 'two', 'three', 'four', 'five', 'six']

const LoadingTiles = ({ count }: { count: number }) =>
  placeholders.slice(0, count).map(key => (
    <li
      key={key}
      aria-hidden='true'
    >
      <Skeleton className='h-18 w-full rounded-control' />
    </li>
  ))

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
  const typeText = useTranslations('sharedUi.machineType')
  const tile = (type: WorkflowMachineType | 'none', icon: Icon) => {
    const word = type === 'none' ? type : machineTypeWord(type)
    return (
      <JobTile
        key={type}
        icon={icon}
        title={typeText('name', { type: word })}
        detail={type === 'none' ? t('noMachine') : typeText('description', { type: word })}
        href={withQuery(pagePath('/automations/workflows/new'), { type })}
      />
    )
  }
  return (
    <StandardPage>
      <PageHeader page='/automations/workflows/new' />
      <PageContent className='grid content-start gap-10'>
        {loading || starters.length > 0 ? (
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
          title={starters.length > 0 || loading ? t('startEmpty') : t('title')}
          description={starters.length > 0 || loading ? `${t('title')} ${t('description')}` : t('description')}
        >
          <JobTiles label={t('title')}>
            {loading ? (
              <LoadingTiles count={types.length + 1} />
            ) : (
              <>
                {types.map(type => tile(type, typeIcons[type]))}
                {tile('none', IconServerOff)}
              </>
            )}
          </JobTiles>
        </Section>
      </PageContent>
    </StandardPage>
  )
}
