'use client'

import { IconArrowBackUp, IconArrowForwardUp, IconFocusCentered, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { PageActionBar, PageBarButton } from '@/shared/ui/page/page-action-bar'
import type { useAutomationEditorHistory } from '../../editor/use-automation-editor-history'

export type EditorHistoryControls = Pick<
  ReturnType<typeof useAutomationEditorHistory>,
  'canUndo' | 'canRedo' | 'undo' | 'redo'
>

/** The workflow editor's own tools in the bar of a phone: add a step, undo, redo and fit the drawing to the screen. */
export function WorkflowMobileEditorBar({
  history,
  onAddStep,
  onFit
}: {
  history?: EditorHistoryControls
  onAddStep: () => void
  onFit: () => void
}) {
  const t = useTranslations('automationSteps.canvas')
  return (
    <PageActionBar
      page='/automations/workflows/[id]'
      label={t('editorToolbar')}
    >
      <PageBarButton
        label={t('addStep')}
        icon={IconPlus}
        accent
        onClick={onAddStep}
      />
      {history ? (
        <>
          <PageBarButton
            label={t('undo')}
            icon={IconArrowBackUp}
            disabled={!history.canUndo}
            onClick={history.undo}
          />
          <PageBarButton
            label={t('redo')}
            icon={IconArrowForwardUp}
            disabled={!history.canRedo}
            onClick={history.redo}
          />
        </>
      ) : null}
      <PageBarButton
        label={t('fit')}
        icon={IconFocusCentered}
        onClick={onFit}
      />
    </PageActionBar>
  )
}
