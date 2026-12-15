import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { AppWorkflowRunHistory } from './app-workflow-run-history'
import { RunHistoryBackButton } from './run-history-back-button'

const noop = () => undefined

export const AppWorkflowRunDetailsLoading = () => {
  const t = useTranslations('viewer.workflows')
  return (
    <Section
      title={t('details.label')}
      surface='plain'
      headingSpacing='compact'
    >
      <WorkflowRunSummaryPanel
        compact
        loading
        fields={(['runId', 'created', 'started', 'finished', 'duration', 'trigger', 'profile'] as const).map(field => ({
          label: t(`fields.${field}`),
          value: null
        }))}
      />
    </Section>
  )
}

export function AppWorkflowsLoading() {
  const t = useTranslations('viewer.workflows')
  const runId = useSearchParams().get('run')
  return runId ? (
    <div className='grid min-w-0 gap-3'>
      <RunHistoryBackButton disabled />
      <AppWorkflowRunDetailsLoading />
    </div>
  ) : (
    <AppWorkflowRunHistory
      loading
      href={() => '#'}
      onOpen={noop}
      launch={
        <Button
          variant='secondary'
          disabled
        >
          {t('launch')}
        </Button>
      }
    />
  )
}
