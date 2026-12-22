import { Suspense } from 'react'
import { AutomationEditorPageSkeleton } from '../../automations-page/automation-page-skeletons'
import { AutomationEditorPage } from '../../automations-page/editor/automation-editor-page'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import { loadWorkflowEditor } from './page-data.server'
import type { AvailableMachineType } from '@/shared/model/workflows/workflow-machine'

type EditorRouteProps =
  { params: Promise<{ id: string }>; newType?: undefined } | { params?: undefined; newType: AvailableMachineType }

async function WorkflowEditorContent({ params, newType }: EditorRouteProps) {
  const id = (await params)?.id
  const result = await loadWorkflowEditor(id)
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        page={id === undefined ? '/automations/workflows/new' : '/automations/workflows/[id]'}
        requestId={result.requestId}
      />
    )
  return (
    <AutomationEditorPage
      {...result.data}
      newType={newType}
    />
  )
}

export function AutomationEditorPageEntry(props: EditorRouteProps) {
  return (
    <Suspense fallback={<AutomationEditorPageSkeleton creating={props.params === undefined} />}>
      <WorkflowEditorContent {...props} />
    </Suspense>
  )
}
