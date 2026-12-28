import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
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
    <FormDialog
      open={Boolean(currentProvider)}
      onOpenChange={open => {
        if (!open) onClose()
      }}
      onClosed={() => onOpenChangeComplete(false)}
      editor
      title={t('title')}
      description={t('description')}
    >
      {provider ? (
        <DialogForm
          browserValidation
          submitLabel={openAi ? t('connectOpenAi') : t('connect')}
          pendingLabel={t('connecting')}
          submitDisabled={!provider.id.trim() || !provider.baseUrl.trim() || (openAi && !provider.apiKey?.trim())}
          pending={isSaving}
          failure={error ? { message: error } : null}
          failureTitle={t('connectFailed')}
          onSubmit={onSave}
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
        </DialogForm>
      ) : null}
    </FormDialog>
  )
}
