import { useEffect, useState } from 'react'
import { IconCheck, IconRefresh } from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { StateTransition } from '@/components/ui/state-transition'
import { useValueChange } from '@/hooks/use-value-change'
import { isModelDownloadActive } from '@/shared/model/ai-model-download'
import { ProviderModelPurposes } from './provider-model-purposes'
import type { AutomationAiProviderModelRole } from './provider-form-model'
import type { AutomationAiProviderModelDownload, AutomationAiProviderRemoteModel } from '@/shared/contracts/ai-provider'

type ModelSource = 'available' | 'manual' | 'download'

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
  const [source, setSource] = useState<ModelSource>('available')
  const [modelId, setModelId] = useState('')
  const [label, setLabel] = useState('')
  const [roles, setRoles] = useState<AutomationAiProviderModelRole[]>(['controller', 'planner'])
  const [submitting, setSubmitting] = useState(false)
  const busy = isSubmitting || submitting
  const availableModels = remoteModels.filter(model => !configuredModelIds.includes(model.id))
  const duplicate = configuredModelIds.includes(modelId.trim())
  const openAi = providerKind === 'openai'

  useValueChange([open, onLoadRemoteModels], () => {
    if (!open) return
    setSource('available')
    setModelId('')
    setLabel('')
    setRoles(['controller', 'planner'])
  })
  useEffect(() => {
    if (open) void onLoadRemoteModels()
  }, [open, onLoadRemoteModels])

  const submit = async () => {
    setSubmitting(true)
    try {
      if (source === 'download') {
        await onDownload(modelId, label)
        onOpenChange(false)
      } else if (await onAddExisting(modelId, label, roles)) onOpenChange(false)
    } catch {
      // Keep the draft open; the controller reports the failed operation.
    } finally {
      setSubmitting(false)
    }
  }

  const modelDetails = (
    <div className='grid gap-5'>
      <FormField
        controlId='provider-model-label'
        label={t('displayName')}
        description={t('displayNameDescription')}
        layout='vertical'
      >
        <Input
          value={label}
          onChange={event => setLabel(event.target.value)}
          placeholder={modelId || undefined}
        />
      </FormField>
      <ProviderModelPurposes
        roles={roles}
        onChange={setRoles}
        disabled={busy}
      />
    </div>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!busy) onOpenChange(next)
      }}
    >
      <DialogContent
        data-editor-dialog=''
        className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{openAi ? t('descriptionOpenAi') : t('description')}</DialogDescription>
        </DialogHeader>
        <fieldset
          disabled={busy}
          className='grid min-w-0 gap-6'
        >
          <FormField
            controlId='provider-model-source'
            label={t('source')}
            layout='vertical'
          >
            <Select
              value={source}
              disabled={busy}
              onValueChange={value => {
                setSource(value)
                setModelId('')
                setLabel('')
              }}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='available'>{t('sources.available')}</SelectItem>
                <SelectItem value='manual'>{t('sources.manual')}</SelectItem>
                {providerKind === 'ollama' ? <SelectItem value='download'>{t('sources.download')}</SelectItem> : null}
              </SelectContent>
            </Select>
          </FormField>
          {source === 'available' ? (
            <div className='grid gap-3'>
              <FormField
                controlId='provider-model-available'
                label={t('available')}
                layout='vertical'
                description={t('availableDescription')}
                error={remoteModelsError ?? undefined}
              >
                <SingleSelectCombobox
                  value={modelId}
                  disabled={busy || isLoadingRemoteModels}
                  placeholder={isLoadingRemoteModels ? t('loadingAvailable') : t('searchAvailable')}
                  options={availableModels.map(model => ({
                    value: model.id,
                    label: model.label || model.id,
                    description: [model.id, model.parameterSize, model.quantizationLevel].filter(Boolean).join(' · ')
                  }))}
                  onValueChange={id => {
                    setModelId(id)
                    setLabel(remoteModels.find(model => model.id === id)?.label ?? '')
                  }}
                />
              </FormField>
              <Button
                type='button'
                variant='ghost'
                className='justify-self-start'
                disabled={busy || isLoadingRemoteModels}
                onClick={() => void onLoadRemoteModels()}
              >
                <IconRefresh className='size-4' /> {t('refresh')}
              </Button>
              {!isLoadingRemoteModels && !remoteModelsError && availableModels.length === 0 ? (
                <p className='text-sm text-foreground-muted'>
                  {providerKind === 'ollama' ? t('noneFoundOllama') : t('noneFound')}
                </p>
              ) : null}
            </div>
          ) : (
            <FormField
              controlId='provider-model-id'
              label={t('modelId')}
              layout='vertical'
              error={duplicate ? t('duplicate') : undefined}
              description={source === 'download' ? t('modelIdDownload') : t('modelIdManual')}
            >
              <Input
                value={modelId}
                placeholder={t('modelIdPlaceholder')}
                onChange={event => setModelId(event.target.value)}
              />
            </FormField>
          )}
          {source === 'download' ? (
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
              <Notice description={t('downloadNotice')} />
            </>
          ) : null}
          {source !== 'download' && openAi ? (
            <Section
              surface='plain'
              title={t('options')}
              description={t('optionsDescription')}
              collapsible
              headingSpacing='compact'
            >
              {modelDetails}
            </Section>
          ) : null}
          {source !== 'download' && !openAi ? modelDetails : null}
        </fieldset>
        <DialogActions
          cancelVariant='ghost'
          onCancel={() => onOpenChange(false)}
          pending={busy}
          pendingLabel={source === 'download' ? t('startingDownload') : t('adding')}
          disabled={
            !modelId.trim() ||
            duplicate ||
            (source !== 'download' && roles.length === 0) ||
            (source === 'available' && isLoadingRemoteModels)
          }
          onSubmit={() => void submit()}
          submitLabel={source === 'download' ? t('downloadAndAdd') : t('submit')}
        />
      </DialogContent>
    </Dialog>
  )
}

export const ProviderModelDownloadStatus = ({ download }: { download: AutomationAiProviderModelDownload }) => {
  const t = useTranslations('settingsOrchestrator.ai.download')
  const format = useFormatter()
  const isActive = isModelDownloadActive(download)
  const percent = typeof download.percent === 'number' ? download.percent : null
  let variant: 'success' | 'danger' | 'neutral' = 'neutral'
  let label = download.status === 'queued' ? t('queued') : t('downloading')
  if (download.status === 'completed') {
    variant = 'success'
    label = t('downloaded')
  }
  if (download.status === 'failed') {
    variant = 'danger'
    label = t('failed')
  }
  return (
    <div className='grid min-w-40 gap-1'>
      <div className='flex items-center gap-2'>
        <Badge variant={variant}>
          <StateTransition
            identity={download.id}
            state={download.status}
          >
            {download.status === 'completed' ? (
              <IconCheck
                aria-hidden
                className='size-3.5'
              />
            ) : null}
            {label}
          </StateTransition>
        </Badge>
        {percent !== null ? (
          <span className='text-xs text-foreground-muted'>{format.number(percent / 100, 'percent')}</span>
        ) : null}
      </div>
      <p className='line-clamp-2 text-xs text-foreground-muted'>{download.message}</p>
      <OperationProgress
        label={t('progress', { model: download.modelId })}
        value={percent}
        active={isActive}
      />
    </div>
  )
}
