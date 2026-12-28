import { AutomationEditorPage } from '../../automations-page/editor/automation-editor-page'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import { loadWorkflowEditor } from './page-data.server'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type EditorRouteProps =
  { params: Promise<{ id: string }>; newType?: undefined } | { params?: undefined; newType: WorkflowMachineType }

export async function AutomationEditorPageEntry({ params, newType }: EditorRouteProps) {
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
