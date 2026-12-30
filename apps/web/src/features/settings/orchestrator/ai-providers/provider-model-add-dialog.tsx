import { useEffect, useId, useState } from 'react'
import { IconArrowLeft, IconSearch } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Hint } from '@/components/ui/hint'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { useValueChange } from '@/hooks/use-value-change'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { ProviderModelPurposes } from './provider-model-purposes'
import { normalizeModelRoles } from './provider-model-usage'
import type { AutomationAiProviderModelRole } from './provider-form-model'
import type { AutomationAiProviderRemoteModel } from '@/shared/contracts/ai-provider'

/** Pick a model, enter its ID or download one; then confirm the name and purposes. */
type Step = 'choose' | 'enter' | 'download' | 'details'

const defaultRoles = (model?: AutomationAiProviderRemoteModel): AutomationAiProviderModelRole[] =>
  normalizeModelRoles(model?.capabilities?.vision ? ['controller', 'planner', 'vision'] : ['controller', 'planner'])

const modelFacts = (model: AutomationAiProviderRemoteModel) =>
  [model.parameterSize, model.quantizationLevel].filter(Boolean).join(' · ')

const matches = (model: AutomationAiProviderRemoteModel, query: string) => {
  const needle = query.trim().toLowerCase()
  return !needle || model.id.toLowerCase().includes(needle) || model.label.toLowerCase().includes(needle)
}

const ModelList = ({
  models,
  loading,
  value,
  onValueChange,
  onConfirm
}: {
  models: AutomationAiProviderRemoteModel[]
  loading: boolean
  value: string
  onValueChange: (id: string) => void
  onConfirm: (id: string) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.addModel')
  if (loading)
    return (
      <div
        role='status'
        aria-label={t('loadingAvailable')}
        className='grid gap-1 p-1'
      >
        {[0, 1, 2].map(row => (
          <Skeleton
            key={row}
            className='h-11 w-full'
          />
        ))}
      </div>
    )
  return (
    <RadioGroup
      aria-label={t('available')}
      value={value}
      onValueChange={next => onValueChange(String(next))}
      className='grid gap-0.5 p-1'
    >
      {models.map(model => {
        const facts = modelFacts(model)
        return (
          <RadioOption
            key={model.id}
            value={model.id}
            className='min-h-11 py-1.5'
            onDoubleClick={() => onConfirm(model.id)}
          >
            <span className='grid min-w-0 flex-1 text-left'>
              <span className='truncate font-medium'>{model.label || model.id}</span>
              {model.label && model.label !== model.id ? (
                <span className='truncate font-mono text-xs text-foreground-muted'>{model.id}</span>
              ) : null}
            </span>
            {model.capabilities?.vision ? <Badge variant='neutral'>{t('vision')}</Badge> : null}
            {facts ? <span className='shrink-0 text-xs text-foreground-muted'>{facts}</span> : null}
          </RadioOption>
        )
      })}
    </RadioGroup>
  )
}

export const ProviderModelAddDialog = ({
  open,
  isSubmitting,
  isLoadingRemoteModels,
  providerKind,
  remoteModels,
  remoteModelsError,
  onLoadRemoteModels,
  onOpenChange,
  onAddExisting,
  onDownload,
  configuredModelIds = []
}: {
  open: boolean
  isSubmitting: boolean
  isLoadingRemoteModels: boolean
  providerKind: string
  remoteModels: AutomationAiProviderRemoteModel[]
  remoteModelsError: string | null
  configuredModelIds?: string[]
  onLoadRemoteModels: () => void | Promise<void>
  onOpenChange: (open: boolean) => void
  onAddExisting: (
    modelId: string,
    label?: string,
    roles?: AutomationAiProviderModelRole[]
  ) => boolean | Promise<boolean>
  onDownload: (modelId: string, label?: string) => Promise<void>
}) => {
  const t = useTranslations('settingsOrchestrator.ai.addModel')
  const searchId = useId()
  const [step, setStep] = useState<Step>('choose')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [modelId, setModelId] = useState('')
  const [label, setLabel] = useState('')
  const [roles, setRoles] = useState<AutomationAiProviderModelRole[]>(defaultRoles())
  const { run, pending: submitting } = useAction()
  const busy = isSubmitting || submitting
  const ollama = providerKind === 'ollama'
  const availableModels = remoteModels.filter(model => !configuredModelIds.includes(model.id))
  const shownModels = availableModels.filter(model => matches(model, query))
  const chosen = remoteModels.find(model => model.id === modelId)
  const duplicate = configuredModelIds.includes(modelId.trim())

  useValueChange([open, onLoadRemoteModels], () => {
    if (!open) return
    setStep('choose')
    setQuery('')
    setSelectedId('')
    setModelId('')
    setLabel('')
    setRoles(defaultRoles())
  })
  useEffect(() => {
    if (open) void onLoadRemoteModels()
  }, [open, onLoadRemoteModels])

  const showDetails = (id: string) => {
    const model = remoteModels.find(item => item.id === id)
    setModelId(id)
    setLabel(model && model.label !== model.id ? model.label : '')
    setRoles(defaultRoles(model))
    setStep('details')
  }
  const showEntry = (next: 'enter' | 'download') => {
    setModelId(query.trim())
    setLabel('')
    setStep(next)
  }

  const submit = () =>
    // Keep the draft open after a failure; the controller reports the failed operation.
    run(async () => {
      if (step === 'download') {
        await onDownload(modelId.trim(), label)
        onOpenChange(false)
      } else if (await onAddExisting(modelId.trim(), label, roles)) onOpenChange(false)
    })

  const back = (
    <Button
      type='button'
      variant='ghost'
      className='mr-auto'
      disabled={busy}
      onClick={() => setStep('choose')}
    >
      <IconArrowLeft className='size-4' /> {t('back')}
    </Button>
  )

  let description = t('description')
  if (step === 'choose') description = providerKind === 'openai' ? t('descriptionOpenAi') : t('chooseDescription')
  if (step === 'enter') description = t('modelIdManual')
  if (step === 'download') description = t('modelIdDownload')

  let body: React.ReactNode = null
  let footer: React.ReactNode = null
  if (step === 'choose') {
    body = (
      <div className='grid min-w-0 gap-3'>
        <div className='flex gap-2'>
          <div className='relative min-w-0 flex-1'>
            <IconSearch
              aria-hidden
              className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted'
            />
            <Input
              id={searchId}
              type='search'
              aria-label={t('search')}
              placeholder={t('search')}
              className='pl-9'
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
          <PlatformPageRefreshButton
            label={t('refresh')}
            isRefreshing={isLoadingRemoteModels}
            refreshResult={{ version: remoteModels, succeeded: !remoteModelsError }}
            onRefresh={() => void onLoadRemoteModels()}
          />
        </div>
        {remoteModelsError ? (
          <Notice
            tone='danger'
            title={t('listFailed')}
            description={remoteModelsError}
            retry={{ onRetry: () => void onLoadRemoteModels(), size: 'sm' }}
          />
        ) : (
          <div className='scrollbar-thin max-h-72 min-h-0 overflow-y-auto rounded-control border border-control-border/60'>
            {!isLoadingRemoteModels && shownModels.length === 0 ? (
              <p className='px-3 py-4 text-sm text-foreground-muted'>
                {availableModels.length ? t('noMatches') : t('noneFound')}
              </p>
            ) : (
              <ModelList
                models={shownModels}
                loading={isLoadingRemoteModels}
                value={selectedId}
                onValueChange={setSelectedId}
                onConfirm={showDetails}
              />
            )}
          </div>
        )}
        <p className='text-sm text-foreground-muted'>
          {t('notListed')}{' '}
          <Button
            type='button'
            variant='link'
            className='h-auto p-0'
            onClick={() => showEntry('enter')}
          >
            {t('sources.manual')}
          </Button>
          {ollama ? (
            <>
              {' · '}
              <Button
                type='button'
                variant='link'
                className='h-auto p-0'
                onClick={() => showEntry('download')}
              >
                {t('sources.download')}
              </Button>
            </>
          ) : null}
        </p>
      </div>
    )
    footer = (
      <DialogActions
        cancelVariant='ghost'
        onCancel={() => onOpenChange(false)}
        disabled={!selectedId || !availableModels.some(model => model.id === selectedId)}
        onSubmit={() => showDetails(selectedId)}
        submitLabel={t('continue')}
      />
    )
  }
  if (step === 'enter' || step === 'download') {
    body = (
      <div className='grid min-w-0 gap-5'>
        <FormField
          controlId='provider-model-id'
          label={t('modelId')}
          layout='vertical'
          error={duplicate ? t('duplicate') : undefined}
        >
          <Input
            spellCheck={false}
            value={modelId}
            placeholder={t('modelIdPlaceholder')}
            onChange={event => setModelId(event.target.value)}
          />
        </FormField>
        {step === 'download' ? (
          <>
            <FormField
              controlId='provider-model-label'
              label={t('displayNameOptional')}
              layout='vertical'
            >
              <Input
                value={label}
                onChange={event => setLabel(event.target.value)}
                placeholder={modelId || undefined}
              />
            </FormField>
            <Hint>{t('downloadNotice')}</Hint>
          </>
        ) : null}
      </div>
    )
    const invalid = !modelId.trim() || duplicate
    footer =
      step === 'download' ? (
        <DialogActions
          leading={back}
          cancelVariant='ghost'
          onCancel={() => onOpenChange(false)}
          pending={busy}
          pendingLabel={t('startingDownload')}
          disabled={invalid}
          onSubmit={() => void submit()}
          submitLabel={t('downloadAndAdd')}
        />
      ) : (
        <DialogActions
          leading={back}
          cancelVariant='ghost'
          onCancel={() => onOpenChange(false)}
          disabled={invalid}
          onSubmit={() => showDetails(modelId.trim())}
          submitLabel={t('continue')}
        />
      )
  }
  if (step === 'details') {
    const facts = chosen ? modelFacts(chosen) : ''
    body = (
      <div className='grid min-w-0 gap-5'>
        <div className='flex min-w-0 items-center gap-3 rounded-control bg-foreground/4 px-3 py-2'>
          <span className='grid min-w-0 flex-1'>
            <span className='truncate font-mono text-sm'>{modelId}</span>
            {facts ? <span className='text-xs text-foreground-muted'>{facts}</span> : null}
          </span>
          {chosen?.capabilities?.vision ? <Badge variant='neutral'>{t('vision')}</Badge> : null}
        </div>
        <FormField
          controlId='provider-model-label'
          label={t('displayName')}
          description={t('displayNameDescription')}
          layout='vertical'
        >
          <Input
            value={label}
            onChange={event => setLabel(event.target.value)}
            placeholder={modelId}
          />
        </FormField>
        <ProviderModelPurposes
          roles={roles}
          onChange={setRoles}
          disabled={busy}
        />
      </div>
    )
    footer = (
      <DialogActions
        leading={back}
        cancelVariant='ghost'
        onCancel={() => onOpenChange(false)}
        pending={busy}
        pendingLabel={t('adding')}
        disabled={!modelId.trim() || duplicate || roles.length === 0}
        onSubmit={() => void submit()}
        submitLabel={t('submit')}
      />
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!busy) onOpenChange(next)
      }}
    >
      <DialogContent
        data-editor-dialog=''
        className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <fieldset
          disabled={busy}
          className='grid min-w-0'
        >
          {body}
        </fieldset>
        {footer}
      </DialogContent>
    </Dialog>
  )
}
