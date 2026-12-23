import { cutText } from '@rebroid/core/text/cut-text'
import { isDeviceShortcutTarget } from '@/shared/model/shortcut-target'
import { isAndroidWorkflow, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import type { ShortcutOptions, WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

type WorkflowShortcutInputSettings = NonNullable<WorkflowShortcutInput['inputSettings']>

export type ProfileBinding = 'current' | 'persistent' | 'temporary'

/** The editable fields of a workflow shortcut. `dirty` turns on with the first edit. */
export type ShortcutDraft = {
  name: string
  workflow: string
  settings?: WorkflowShortcutInputSettings
  targetValue: string
  start: boolean
  openViewer: boolean
  binding: ProfileBinding
  profileName: string
  dirty: boolean
}

type ShortcutWorkflowOption = ShortcutOptions['workflows'][number]
type ShortcutTargetOption = ShortcutOptions['targets'][number]
type DraftFields = Omit<ShortcutDraft, 'dirty' | 'workflow'>

export type ShortcutDraftAction =
  | { type: 'edit'; fields: Partial<DraftFields> }
  | { type: 'select-workflow'; id: string; workflows: readonly ShortcutWorkflowOption[] }

export const targetOptionValue = (target: { kind: string; id: string }) => target.kind + ':' + target.id

const savedTargetValue = (target: WorkflowShortcutInput['target']) =>
  isDeviceShortcutTarget(target)
    ? targetOptionValue({ kind: target.kind, id: target.targetDeviceId })
    : workflowTargetKey(target)

export function initialShortcutDraft(seed?: WorkflowShortcutInput): ShortcutDraft {
  const managed = seed?.target.kind === 'managed' ? seed.target : undefined
  const pinned = managed?.profile.binding === 'pinned' ? managed.profile : undefined
  return {
    name: seed?.name ?? '',
    workflow: seed?.automationId ?? '',
    settings: seed?.inputSettings,
    targetValue: seed ? savedTargetValue(seed.target) : '',
    start: managed?.startPolicy === 'start-if-needed',
    openViewer: seed?.presentation === 'open-viewer-on-success',
    binding: pinned?.profileMode ?? 'current',
    profileName: pinned?.profileName ?? 'default',
    dirty: false
  }
}

export function shortcutDraftReducer(draft: ShortcutDraft, action: ShortcutDraftAction): ShortcutDraft {
  if (action.type === 'edit') return { ...draft, ...action.fields, dirty: true }
  const previous = action.workflows.find(item => item.id === draft.workflow)
  const keepName = draft.name && draft.name !== previous?.name
  return {
    ...draft,
    workflow: action.id,
    settings: action.id === draft.workflow ? draft.settings : undefined,
    name: keepName ? draft.name : cutText(action.workflows.find(item => item.id === action.id)?.name ?? '', 60),
    dirty: true
  }
}

/** The saved input settings that still match the selected workflow's input revision. */
export function currentInputSettings(draft: ShortcutDraft, workflow?: ShortcutWorkflowOption) {
  const revision = workflow?.inputRevision ?? 0
  return draft.settings?.revision === revision ? draft.settings : undefined
}

function profileOf(draft: ShortcutDraft) {
  if (draft.binding === 'current') return { binding: 'current' as const }
  return {
    binding: 'pinned' as const,
    profileMode: draft.binding,
    profileName: draft.binding === 'temporary' ? 'temporary' : draft.profileName.trim()
  }
}

export function canSaveShortcutDraft(
  draft: ShortcutDraft,
  workflow?: ShortcutWorkflowOption,
  target?: ShortcutTargetOption
) {
  if (!draft.name.trim() || !workflow || !target || !isAndroidWorkflow(workflow)) return false
  return !(target.kind === 'managed' && draft.binding === 'persistent' && !draft.profileName.trim())
}

export function shortcutDraftInput(
  draft: ShortcutDraft,
  workflow: ShortcutWorkflowOption,
  target: ShortcutTargetOption
): WorkflowShortcutInput {
  const settings = currentInputSettings(draft, workflow)
  return {
    name: draft.name.trim(),
    automationId: draft.workflow,
    ...(workflow.inputs?.length && {
      inputSettings: {
        revision: workflow.inputRevision ?? 0,
        textValues: settings?.textValues ?? {},
        askBeforeRun: settings?.askBeforeRun ?? false
      }
    }),
    presentation: draft.openViewer ? 'open-viewer-on-success' : 'stay-here',
    target:
      target.kind === 'external'
        ? { kind: 'external', targetDeviceId: target.id }
        : {
            kind: 'managed',
            targetDeviceId: target.id,
            startPolicy: draft.start ? 'start-if-needed' : 'require-running',
            profile: profileOf(draft)
          }
  }
}
