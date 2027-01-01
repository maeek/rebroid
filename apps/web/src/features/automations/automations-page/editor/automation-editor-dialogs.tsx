import { IconCircleCheck, IconSparkles } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Hint } from '@/components/ui/hint'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Section } from '@/components/ui/section'
import { Textarea } from '@/components/ui/textarea'
import { selectCatalogModel } from '@/shared/model/ai-model-catalog'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { AiModelPicker } from '@/shared/ui/ai/ai-model-picker'
import { AiPromptComposer } from '@/shared/ui/ai/ai-prompt-composer'
import type { AiDraftLogItem, AiDraftStatus } from './use-automation-ai-draft'
import type { AutomationAiModelCatalogProvider } from '@/shared/contracts/ai-provider'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** The planner models offered for drafting and the one chosen. */
export type AiDraftModelChoice = {
  catalog: AutomationAiModelCatalogProvider[]
  status: 'loading' | 'ready' | 'error'
  providerId: string
  modelId: string
  onSelect: (providerId: string, modelId: string) => void
}

/** The prompt, the drafting run and its result. */
export type AiDraftRun = {
  prompt: string
  onPromptChange: (prompt: string) => void
  status: AiDraftStatus
  log: AiDraftLogItem[]
  error: string | null
  hasResult: boolean
  onGenerate: () => void
  onCancel: () => void
  onApply: () => void
}

/** A question the planner asked before it can finish the draft. */
export type AiDraftClarification = {
  question: string | null
  answer: string
  onAnswerChange: (answer: string) => void
  onSubmit: () => void
}

export const AiDraftDialog = ({
  open,
  onOpenChange,
  type,
  busy,
  canManageAi,
  models,
  draft,
  clarification
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What the edited workflow runs on. Null without a machine. */
  type: WorkflowMachineType | null
  busy: boolean
  canManageAi: boolean
  models: AiDraftModelChoice
  draft: AiDraftRun
  clarification: AiDraftClarification
}) => {
  const t = useTranslations('automationEditor.aiDraft')
  const { catalog, status: catalogStatus, providerId, modelId, onSelect: onSelectModel } = models
  const {
    prompt,
    onPromptChange,
    status: draftStatus,
    log: draftLog,
    error: draftError,
    hasResult: hasDraftResult,
    onGenerate: onDraft,
    onCancel: onCancelDraft,
    onApply: onApplyDraft
  } = draft
  const {
    question: clarificationQuestion,
    answer: clarificationAnswer,
    onAnswerChange: onClarificationAnswerChange,
    onSubmit: onSubmitClarification
  } = clarification
  const selectedProvider = catalog.find(provider => provider.id === providerId) ?? catalog[0]
  const selectedModel = selectCatalogModel(selectedProvider, modelId, 'planner')
  const running = draftStatus === 'running'
  const needsInput = draftStatus === 'needs-input'
  const completed = draftStatus === 'completed' && hasDraftResult

  const hasModel = Boolean(selectedProvider && selectedModel)
  const canGenerate = hasModel && !busy && !running && Boolean(prompt.trim())
  const latestPhase = draftLog.findLast(item => item.type === 'draft.phase')

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='flex items-center gap-2'>
              <GradientSparklesIcon className='size-5' />
              {t('title')}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          {!hasModel ? (
            <Notice
              loading={catalogStatus === 'loading'}
              tone={catalogStatus === 'error' ? 'danger' : 'info'}
              title={catalogStatus === 'error' ? t('modelsFailedTitle') : t('noModelTitle')}
              description={catalogStatus === 'error' ? t('modelsFailedDescription') : t('noModelDescription')}
              actions={
                canManageAi && catalogStatus === 'ready' ? (
                  <Button
                    variant='secondary'
                    size='sm'
                    asChild
                  >
                    <Link href={pagePath('/admin/integrations/ai-providers')}>{t('openAiSettings')}</Link>
                  </Button>
                ) : null
              }
            />
          ) : (
            <>
              <AiPromptComposer
                value={prompt}
                ariaLabel={t('promptLabel')}
                rows={4}
                variant='plain'
                disabled={running}
                placeholder={t('promptPlaceholder', { type: type === null ? 'none' : machineTypeWord(type) })}
                onChange={onPromptChange}
                onSubmit={() => {
                  if (canGenerate && !needsInput && !completed) onDraft()
                }}
                modelControl={
                  <fieldset
                    disabled={running}
                    inert={running || undefined}
                    className='min-w-0'
                  >
                    <AiModelPicker
                      catalog={catalog}
                      selectedProvider={selectedProvider}
                      selectedModel={selectedModel}
                      onSelectModel={onSelectModel}
                    />
                  </fieldset>
                }
              />
              {running ? (
                <p
                  role='status'
                  className='text-sm text-foreground-muted'
                >
                  {latestPhase?.message ?? t('preparing')}
                </p>
              ) : null}
              {completed ? (
                <Hint
                  live
                  title={t('readyTitle')}
                  className='text-sm'
                >
                  {t('readyDescription')}
                </Hint>
              ) : null}
              {draftError ? (
                <Notice
                  tone='danger'
                  title={t('failedTitle')}
                  description={draftError}
                />
              ) : null}
              {needsInput && clarificationQuestion ? (
                <FormField
                  controlId='workflow-draft-answer'
                  label={clarificationQuestion}
                  layout='vertical'
                >
                  <Textarea
                    value={clarificationAnswer}
                    rows={2}
                    className='resize-none'
                    onChange={event => onClarificationAnswerChange(event.target.value)}
                  />
                </FormField>
              ) : null}
              {draftLog.length > 0 ? (
                <Section
                  surface='plain'
                  title={t('details')}
                  headingSpacing='compact'
                  collapsible
                >
                  <div className='grid max-h-32 gap-1 overflow-y-auto transform-gpu break-words text-xs text-foreground-muted'>
                    {draftLog.map(item => (
                      <div key={item.id}>{item.message}</div>
                    ))}
                  </div>
                </Section>
              ) : null}
            </>
          )}
          <DialogFooter>
            <Button
              variant='secondary'
              onClick={running ? onCancelDraft : () => onOpenChange(false)}
            >
              {running ? t('cancelGeneration') : t('close')}
            </Button>
            {hasModel && completed ? (
              <Button onClick={onApplyDraft}>
                <IconCircleCheck
                  aria-hidden='true'
                  className='size-4'
                />{' '}
                {t('apply')}
              </Button>
            ) : null}
            {hasModel && needsInput ? (
              <Button
                disabled={!clarificationAnswer.trim() || busy}
                onClick={onSubmitClarification}
              >
                {t('continue')}
              </Button>
            ) : null}
            {hasModel && !completed && !needsInput ? (
              <MutationButton
                pending={running}
                pendingLabel={t('generating')}
                disabled={!canGenerate}
                onClick={onDraft}
              >
                <IconSparkles
                  aria-hidden='true'
                  className='size-4'
                />
                {draftError ? t('tryAgain') : t('generate')}
              </MutationButton>
            ) : null}
          </DialogFooter>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
