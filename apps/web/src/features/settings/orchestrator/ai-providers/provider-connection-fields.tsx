import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { providerConnectionDefaults, type ProviderFormState } from './provider-form-model'

const apiKeyDescriptionKey = (hasSavedKey: boolean, openAi: boolean) => {
  if (hasSavedKey) return 'apiKeySaved'
  if (openAi) return 'apiKeyOpenAi'
  return 'apiKeyOptional'
}

export const ProviderConnectionFields = ({
  provider,
  mode,
  onChange,
  onKindChange
}: {
  provider: ProviderFormState
  mode: 'create' | 'edit'
  onChange: (patch: Partial<ProviderFormState>) => void
  onKindChange?: (kind: ProviderFormState['kind']) => void
}) => {
  const t = useTranslations('settingsOrchestrator.ai.connection')
  const idPrefix = `provider-${mode}`
  const openAi = provider.kind === 'openai'
  const defaults = providerConnectionDefaults[provider.kind]

  const changeKind = (kind: ProviderFormState['kind']) => {
    if (onKindChange) {
      onKindChange(kind)
      return
    }
    const next = providerConnectionDefaults[kind]
    onChange({
      kind,
      protocol: next.protocol,
      serverFlavor: next.serverFlavor
    })
  }

  return (
    <div className='grid gap-5'>
      <FormField
        controlId={`${idPrefix}-kind`}
        label={t('provider')}
        field='kind'
        layout='vertical'
      >
        <Select
          value={provider.kind}
          onValueChange={changeKind}
        >
          <SelectTrigger
            id={`${idPrefix}-kind`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='openai'>{t('kinds.openai')}</SelectItem>
            <SelectItem value='ollama'>{t('kinds.ollama')}</SelectItem>
            <SelectItem value='openai-compatible'>{t('kinds.openaiCompatible')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        controlId={`${idPrefix}-api-key`}
        label={t('apiKey')}
        field='apiKey'
        description={t(apiKeyDescriptionKey(mode === 'edit' && Boolean(provider.apiKey), openAi))}
        layout='vertical'
      >
        <Input
          name='apiKey'
          autoComplete='off'
          spellCheck={false}
          value={provider.apiKey ?? ''}
          type='password'
          onChange={event => onChange({ apiKey: event.target.value || null })}
        />
      </FormField>
      <FormField
        controlId={`${idPrefix}-base-url`}
        label={t('baseUrl')}
        field='baseUrl'
        description={openAi ? undefined : t('baseUrlDescription')}
        layout='vertical'
      >
        <Input
          name='baseUrl'
          type='url'
          spellCheck={false}
          value={provider.baseUrl}
          placeholder={defaults.baseUrl || 'https://your-server.example/v1'}
          onChange={event => onChange({ baseUrl: event.target.value })}
        />
      </FormField>
      <Section
        surface='plain'
        title={t('advanced')}
        headingSpacing='compact'
        collapsible
      >
        <div className='grid gap-x-form-column gap-y-5 sm:grid-cols-2'>
          <FormField
            controlId={`${idPrefix}-label`}
            label={t('displayName')}
            field='label'
            layout='vertical'
          >
            <Input
              name='label'
              value={provider.label}
              onChange={event => onChange({ label: event.target.value })}
            />
          </FormField>
          <FormField
            controlId={`${idPrefix}-id`}
            label={t('providerId')}
            description={mode === 'edit' ? t('providerIdEdit') : t('providerIdCreate')}
            layout='vertical'
          >
            <Input
              name='providerId'
              spellCheck={false}
              value={provider.id}
              readOnly={mode === 'edit'}
              onChange={event => onChange({ id: event.target.value })}
            />
          </FormField>
          {!openAi ? (
            <>
              <FormField
                controlId={`${idPrefix}-protocol`}
                label={t('protocol')}
                field='protocol'
                layout='vertical'
              >
                <Select
                  value={provider.protocol ?? defaults.protocol}
                  onValueChange={protocol => onChange({ protocol })}
                >
                  <SelectTrigger
                    id={`${idPrefix}-protocol`}
                    className='w-full'
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='openai-chat-completions'>{t('protocols.openaiChatCompletions')}</SelectItem>
                    <SelectItem value='ollama-native-chat'>{t('protocols.ollamaNativeChat')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                controlId={`${idPrefix}-flavor`}
                label={t('flavor')}
                field='serverFlavor'
                layout='vertical'
              >
                <Select
                  value={provider.serverFlavor ?? defaults.serverFlavor}
                  onValueChange={serverFlavor => onChange({ serverFlavor })}
                >
                  <SelectTrigger
                    id={`${idPrefix}-flavor`}
                    className='w-full'
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='auto'>{t('flavors.auto')}</SelectItem>
                    <SelectItem value='lemonade'>{'Lemonade'}</SelectItem>
                    <SelectItem value='llama-cpp'>{'llama.cpp'}</SelectItem>
                    <SelectItem value='ollama'>{t('kinds.ollama')}</SelectItem>
                    <SelectItem value='openai'>{t('kinds.openai')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </>
          ) : null}
        </div>
      </Section>
    </div>
  )
}
