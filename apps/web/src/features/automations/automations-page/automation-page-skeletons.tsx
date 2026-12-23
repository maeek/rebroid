'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { newWorkflowType, type AvailableMachineType } from '@/shared/model/workflows/workflow-machine'
import { AutomationEditorActions } from './editor/automation-editor-actions'
import { defaultForm } from './editor/builder-utils'
import { WorkflowEditorWorkspace } from './editor/workflow-editor-workspace'
import { WorkflowTypeChooser } from './editor/workflow-type-chooser'
import { AutomationsListPage } from './list/automations-list-page'
import { WorkflowStepsEditor } from './steps/canvas/workflow-steps-editor'
import { AutomationTracesPage } from './traces/automation-traces-page'
import { AutomationTriggersPage } from './triggers/automation-triggers-page'

export const AutomationsListPageSkeleton = ({
  machineTypes = ['android'],
  canManageHistoryRetention = false
}: {
  machineTypes?: readonly AvailableMachineType[]
  canManageHistoryRetention?: boolean
}) => {
  const q = useSearchParams()?.get('q')?.trim() || undefined

  return (
    <AutomationsListPage
      machines={[]}
      automationsPage={{
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
      }}
      gridQuery={{ q }}
      machineTypes={machineTypes}
      canManageHistoryRetention={canManageHistoryRetention}
      loading
    />
  )
}

export const AutomationTriggersPageSkeleton = () => {
  const q = useSearchParams()?.get('q')?.trim() || undefined

  return (
    <AutomationTriggersPage
      targetApps={[]}
      virtualMachines={[]}
      machines={[]}
      initialAutomations={[]}
      triggersPage={{
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
        facets: { tags: [], targetDeviceIds: [], targetVirtualMachines: [] }
      }}
      gridQuery={{ q }}
      loading
    />
  )
}

const noop = () => undefined

/** The cards while the type has to be asked, else the editor. */
export const AutomationCreatePageSkeleton = ({ types }: { types: readonly AvailableMachineType[] }) => {
  const requested = useSearchParams()?.get('type')
  if (newWorkflowType(types, requested)) return <AutomationEditorPageSkeleton creating />
  return (
    <WorkflowTypeChooser
      types={types}
      loading
    />
  )
}

export const AutomationEditorPageSkeleton = ({ creating = false }: { creating?: boolean }) => {
  const t = useTranslations('automationWorkflows.skeleton')
  return (
    <WorkflowEditorWorkspace
      title={
        creating ? (
          t('newWorkflow')
        ) : (
          <>
            <span className='sm:hidden'>{t('workflow')}</span>
            <Skeleton className='hidden h-6 w-48 max-w-full sm:block' />
          </>
        )
      }
      actions={
        <AutomationEditorActions
          busy
          canDraftFromPrompt={false}
          canDelete={!creating}
          yamlOpen={false}
          canSaveOrExport={false}
          onDelete={noop}
          onDraftFromPrompt={noop}
          onExport={noop}
          onImport={noop}
          onSave={noop}
          onToggleYaml={noop}
        />
      }
      type={null}
      yamlOpen={false}
      disabled
      onToggleYaml={noop}
    >
      <FormLoadingBoundary>
        <WorkflowStepsEditor
          steps={defaultForm().steps}
          commands={[]}
          selectedStepKey='spec.steps[0]'
          yamlStepKey={null}
          onSelectStep={noop}
          onYamlStepKeyChange={noop}
          onChange={noop}
          onStepChange={noop}
        />
      </FormLoadingBoundary>
    </WorkflowEditorWorkspace>
  )
}

export const AutomationTracesPageSkeleton = () => (
  <AutomationTracesPage
    applications={[]}
    automation={null}
    runs={[]}
    loading
  />
)

export const AutomationRunPageSkeleton = () => (
  <AutomationTracesPage
    applications={[]}
    automation={null}
    runs={[]}
    selectedRunId={usePathname().split('/').at(-1)}
    loading
  />
)
