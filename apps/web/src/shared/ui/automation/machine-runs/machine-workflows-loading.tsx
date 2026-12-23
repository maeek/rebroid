import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { WorkflowRunSummaryPanel } from '@/shared/ui/automation/workflow-run-summary-panel'
import { MachineRunHistory } from './machine-run-history'
import { RunHistoryBackButton } from './run-history-back-button'

const noop = () => undefined

export const MachineRunDetailsLoading = () => {
  const t = useTranslations('sharedUi.machineRuns')
  return (
    <Section
      title={t('details.label')}
      surface='plain'
      headingSpacing='compact'
    >
      <WorkflowRunSummaryPanel
        compact
        loading
        fields={(['runId', 'created', 'started', 'finished', 'duration', 'trigger'] as const).map(field => ({
          label: t(`fields.${field}`),
          value: null
        }))}
      />
    </Section>
  )
}

export function MachineWorkflowsLoading() {
  const t = useTranslations('sharedUi.machineRuns')
  const runId = useSearchParams().get('run')
  return runId ? (
    <div className='grid min-w-0 gap-3'>
      <RunHistoryBackButton disabled />
      <MachineRunDetailsLoading />
    </div>
  ) : (
    <MachineRunHistory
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
