import { useState, type ComponentProps, type ReactNode } from 'react'
import { IconPlugConnected } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { providerConnectionDefaults, type ProviderFormState } from './provider-form-model'

type FieldLayout = 'stacked' | 'settings'

/** A stacked field in dialogs, or a settings row with the control on the right on the provider page. */
const ConnectionField = ({
  layout,
  ...props
}: Omit<ComponentProps<typeof FormField>, 'layout'> & { layout: FieldLayout }) =>
  layout === 'settings' ? (
    <SettingsField
      wide
      {...props}
    />
  ) : (
    <FormField
      {...props}
      layout='vertical'
    />
  )

/** A summary row whose Change button reveals the rows it summarizes, as in app creation. */
const ExpandableRows = ({
  title,
  summary,
  changeLabel,
  hideLabel,
  children
}: {
  title: ReactNode
  summary: string
  changeLabel: string
  hideLabel: string
  children: ReactNode
}) => {
  const t = useTranslations('settingsOrchestrator.ai.connection')
  const [open, setOpen] = useState(false)
  return (
    <>
      <SettingsItem
        title={title}
        // One line, so the loading placeholder keeps the same height whatever the saved values are.
        description={
          <span
            className='block truncate'
            title={typeof summary === 'string' ? summary : undefined}
          >
            {summary}
          </span>
        }
      >
        <Button
          type='button'
          variant='outline'
          size='sm'
          aria-expanded={open}
          aria-label={open ? hideLabel : changeLabel}
          onClick={() => setOpen(current => !current)}
        >
          {open ? t('done') : t('change')}
        </Button>
      </SettingsItem>
      {/* A fragment, so each field row joins the panel's dividers. */}
      {open ? children : null}
    </>
  )
}

const apiKeyDescriptionKey = (hasSavedKey: boolean, openAi: boolean) => {
  if (hasSavedKey) return 'apiKeySaved'
  if (openAi) return 'apiKeyOpenAi'
  return 'apiKeyOptional'
}

export const ProviderConnectionFields = ({
  provider,
  mode,
  onChange,
  onKindChange,
  layout = 'stacked',
  settingsSection
}: {
  provider: ProviderFormState
  mode: 'create' | 'edit'
  onChange: (patch: Partial<ProviderFormState>) => void
  onKindChange?: (kind: ProviderFormState['kind']) => void
  /** `settings` shows one Connection section whose field groups expand from summary rows. */
  layout?: FieldLayout
  /** For the settings layout: the Connection section's description, header actions, notice and leading rows. */
  settingsSection?: { description?: ReactNode; actions?: ReactNode; notice?: ReactNode; leadingRows?: ReactNode }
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

  const mainFields = (
    <>
      <ConnectionField
        layout={layout}
        controlId={`${idPrefix}-kind`}
        label={t('provider')}
        field='kind'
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
      </ConnectionField>
      <ConnectionField
        layout={layout}
        controlId={`${idPrefix}-api-key`}
        label={t('apiKey')}
        field='apiKey'
        description={t(apiKeyDescriptionKey(mode === 'edit' && Boolean(provider.apiKey), openAi))}
      >
        <Input
          name='apiKey'
          autoComplete='off'
          spellCheck={false}
          value={provider.apiKey ?? ''}
          type='password'
          onChange={event => onChange({ apiKey: event.target.value || null })}
        />
      </ConnectionField>
      <ConnectionField
        layout={layout}
        controlId={`${idPrefix}-base-url`}
        label={t('baseUrl')}
        field='baseUrl'
        description={openAi ? undefined : t('baseUrlDescription')}
      >
        <Input
          name='baseUrl'
          type='url'
          spellCheck={false}
          value={provider.baseUrl}
          placeholder={defaults.baseUrl || 'https://your-server.example/v1'}
          onChange={event => onChange({ baseUrl: event.target.value })}
        />
      </ConnectionField>
    </>
  )
  const advancedFields = (
    <>
      <ConnectionField
        layout={layout}
        controlId={`${idPrefix}-label`}
        label={t('displayName')}
        field='label'
      >
        <Input
          name='label'
          value={provider.label}
          onChange={event => onChange({ label: event.target.value })}
        />
      </ConnectionField>
      <ConnectionField
        layout={layout}
        controlId={`${idPrefix}-id`}
        label={t('providerId')}
        description={mode === 'edit' ? t('providerIdEdit') : t('providerIdCreate')}
      >
        <Input
          name='providerId'
          spellCheck={false}
          value={provider.id}
          readOnly={mode === 'edit'}
          onChange={event => onChange({ id: event.target.value })}
        />
      </ConnectionField>
      {!openAi ? (
        <>
          <ConnectionField
            layout={layout}
            controlId={`${idPrefix}-protocol`}
            label={t('protocol')}
            field='protocol'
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
          </ConnectionField>
          <ConnectionField
            layout={layout}
            controlId={`${idPrefix}-flavor`}
            label={t('flavor')}
            field='serverFlavor'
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
          </ConnectionField>
        </>
      ) : null}
    </>
  )

  if (layout === 'settings') {
    const kindLabel = {
      openai: t('kinds.openai'),
      ollama: t('kinds.ollama'),
      'openai-compatible': t('kinds.openaiCompatible')
    }[provider.kind]
    const protocolLabel =
      (provider.protocol ?? defaults.protocol) === 'ollama-native-chat'
        ? t('protocols.ollamaNativeChat')
        : t('protocols.openaiChatCompletions')
    return (
      <SettingsSection
        icon={<IconPlugConnected />}
        title={t('title')}
        description={settingsSection?.description}
        actions={settingsSection?.actions}
        notice={settingsSection?.notice}
      >
        {settingsSection?.leadingRows}
        <ExpandableRows
          title={t('endpoint')}
          summary={[kindLabel, provider.baseUrl || defaults.baseUrl, provider.apiKey ? t('apiKeySet') : null]
            .filter(Boolean)
            .join(' · ')}
          changeLabel={t('changeEndpoint')}
          hideLabel={t('hideEndpoint')}
        >
          {mainFields}
        </ExpandableRows>
        <ExpandableRows
          title={t('advanced')}
          summary={[provider.label, provider.id, openAi ? null : protocolLabel].filter(Boolean).join(' · ')}
          changeLabel={t('changeAdvanced')}
          hideLabel={t('hideAdvanced')}
        >
          {advancedFields}
        </ExpandableRows>
      </SettingsSection>
    )
  }

  return (
    <div className='grid gap-5'>
      {mainFields}
      <Section
        surface='plain'
        title={t('advanced')}
        headingSpacing='compact'
        collapsible
      >
        <div className='grid gap-x-form-column gap-y-5 sm:grid-cols-2'>{advancedFields}</div>
      </Section>
    </div>
  )
}
