import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { ProviderConnectionFields } from './provider-connection-fields'
import { createProviderDraft, openAiStarterModel, type ProviderFormState } from './provider-form-model'

export const ProviderDialog = ({
  provider: currentProvider,
  existingIds = [],
  error,
  isSaving,
  onChange,
  onClose,
  onSave
}: {
  provider: ProviderFormState | null
  existingIds?: readonly string[]
  error?: string | null
  isSaving: boolean
  onChange: (provider: ProviderFormState | null) => void
  onClose: () => void
  onSave: () => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.dialog')
  const { payload: provider, onOpenChangeComplete } = useDialogPayload(currentProvider)
  const openAi = provider?.kind === 'openai'

  return (
    <Dialog
      open={Boolean(currentProvider)}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={open => {
        if (!open && !isSaving) onClose()
      }}
    >
      <DialogContent
        data-editor-dialog=''
        className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form
          className='grid min-w-0 gap-5'
          onSubmit={event => {
            event.preventDefault()
            if (!isSaving) onSave()
          }}
        >
          {provider ? (
            <fieldset
              disabled={isSaving}
              className='grid min-w-0 gap-5'
            >
              <ProviderConnectionFields
                provider={provider}
                mode='create'
                onChange={patch => onChange({ ...provider, ...patch })}
                onKindChange={kind => onChange(createProviderDraft(kind, existingIds))}
              />
              {openAi ? (
                <FormField
                  controlId='provider-create-starter-model'
                  label={t('starterModel')}
                  description={t('starterModelDescription')}
                  layout='horizontal'
                >
                  <Switch
                    checked={provider.models.length > 0}
                    onCheckedChange={checked => onChange({ ...provider, models: checked ? [openAiStarterModel] : [] })}
                  />
                </FormField>
              ) : (
                <p className='text-sm text-foreground-muted'>{t('chooseLater')}</p>
              )}
            </fieldset>
          ) : null}
          {error ? (
            <Notice
              tone='danger'
              title={t('connectFailed')}
              description={error}
            />
          ) : null}
          <DialogActions
            pending={isSaving}
            pendingLabel={t('connecting')}
            disabled={!provider?.id.trim() || !provider.baseUrl.trim() || (openAi && !provider.apiKey?.trim())}
            submitLabel={openAi ? t('connectOpenAi') : t('connect')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
