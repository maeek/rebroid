'use client'

import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useEgressRouteLabels } from '@/shared/ui/network/use-egress-route-labels'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { EnvironmentField } from './environment-field'
import { LocalNetworksField } from './local-networks-field'
import { catalogueImage, idleStops, sectionFields, takesArguments } from './template-draft'
import type { EditorForm } from './editor-form'
import type { DraftSummary } from './use-draft-summary'

type SectionId = keyof typeof sectionFields

/** What a collapsed section says and whether it stays open, which it does while a field in it is marked. */
const useCollapsed = ({ errors }: EditorForm, summary: DraftSummary, section: SectionId) => {
  const t = useTranslations('workspaceTemplates.editor')
  const revealed = sectionFields[section].some(field => errors[field])
  return { title: t(section), summary: revealed ? t('summary.correct') : summary[section], revealed }
}

type SectionProps = { form: EditorForm; summary: DraftSummary }

/** The select's value for the server's own connection, which has no gateway. */
const direct = 'direct'

const GatewayField = ({ form: { draft, gateways, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor')
  const labels = useEgressRouteLabels()
  const known = gateways ?? []
  const { egressGatewayId } = draft
  if (known.length === 0 && egressGatewayId === null && gateways !== null) return null
  // A saved gateway stays in the list after it was removed, so that the field does not read as the direct route.
  const items: Record<string, string> = {
    [direct]: t('gatewayDirect'),
    ...(egressGatewayId === null ? {} : { [egressGatewayId]: t('gatewayUnknown') }),
    ...Object.fromEntries(known.map(gateway => [gateway.id, labels.option(gateway)]))
  }
  return (
    <SettingsField
      wide
      field='egressGatewayId'
      label={t('gateway')}
      description={gateways === null ? t('gatewaysFailed') : t('gatewayDescription')}
      error={errors.egressGatewayId}
    >
      <Select
        items={items}
        value={egressGatewayId ?? direct}
        onValueChange={value => update({ egressGatewayId: value === direct ? null : String(value) })}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(items).map(([value, label]) => (
            <SelectItem
              key={value}
              value={value}
            >
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsField>
  )
}

const NetworkSection = ({ form, summary }: SectionProps) => {
  const t = useTranslations('workspaceTemplates.editor')
  const { draft, errors, update } = form
  return (
    <SettingsSection {...useCollapsed(form, summary, 'network')}>
      <SettingsField
        field='internet'
        label={t('internet')}
        description={t('internetDescription')}
        error={errors.internet}
      >
        <Switch
          checked={draft.internet}
          onCheckedChange={internet => update({ internet })}
        />
      </SettingsField>
      {draft.internet ? <GatewayField form={form} /> : null}
      <LocalNetworksField
        networks={draft.localNetworks}
        entry={draft.localEntry}
        error={errors.localEntry ?? errors.localNetworks}
        onChange={update}
      />
    </SettingsSection>
  )
}

const LimitsSection = ({ form, summary }: SectionProps) => {
  const t = useTranslations('workspaceTemplates.editor')
  const { draft, catalog, errors, update } = form
  const { containersPerUser, idleMinutes } = workspaceTemplateLimits
  const deploymentStop = catalog.idleMinutes
    ? t('idleWhen.after', { minutes: catalog.idleMinutes })
    : t('idleWhen.never')
  return (
    <SettingsSection {...useCollapsed(form, summary, 'limits')}>
      <SettingsField
        field='containersPerUser'
        label={t('containersPerUser')}
        description={t('containersPerUserDescription')}
        error={errors.containersPerUser}
      >
        <NumberInput
          value={draft.containersPerUser}
          min={containersPerUser.min}
          max={containersPerUser.max}
          step={1}
          unit={t('containersUnit', { count: Number(draft.containersPerUser) || 0 })}
          onChange={event => update({ containersPerUser: event.target.value })}
        />
      </SettingsField>
      <SettingsField
        wide
        field='idleStop'
        label={t('idle')}
        description={t(`idleDescription.${draft.idleStop}`, { when: deploymentStop })}
      >
        <SegmentedControl
          value={draft.idleStop}
          options={idleStops.map(value => ({ value, label: t(`idleOptions.${value}`) }))}
          onValueChange={idleStop => update({ idleStop })}
        />
      </SettingsField>
      {draft.idleStop === 'own' ? (
        <SettingsField
          field='idleMinutes'
          label={t('idleMinutes')}
          error={errors.idleMinutes}
        >
          <NumberInput
            value={draft.idleMinutes}
            min={idleMinutes.min}
            max={idleMinutes.max}
            step={1}
            buttonStep={15}
            unit={t('minutesUnit')}
            onChange={event => update({ idleMinutes: event.target.value })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}

const ScreenSection = ({ form, summary }: SectionProps) => {
  const t = useTranslations('workspaceTemplates.editor')
  const { draft, update } = form
  return (
    <SettingsSection {...useCollapsed(form, summary, 'screen')}>
      <SettingsField
        field='clipboard'
        label={t('clipboard')}
        description={t('clipboardDescription')}
      >
        <Switch
          checked={draft.clipboard}
          onCheckedChange={clipboard => update({ clipboard })}
        />
      </SettingsField>
      <SettingsField
        field='uploads'
        label={t('uploads')}
        description={t('uploadsDescription')}
      >
        <Switch
          checked={draft.uploads}
          onCheckedChange={uploads => update({ uploads })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

/** Commands, the same in every language. */
const exampleArguments = '--start-maximized https://example.com'
const exampleCommand = 'sh -c "exec python3 -m http.server"'

const StartUpSection = ({ form, summary }: SectionProps) => {
  const t = useTranslations('workspaceTemplates.editor')
  const { draft, catalog, errors, update } = form
  const own = draft.image.source === 'own'
  return (
    <SettingsSection {...useCollapsed(form, summary, 'startUp')}>
      {takesArguments(draft, catalog) ? (
        <SettingsField
          wide
          field='appArguments'
          label={t('arguments')}
          description={t('argumentsDescription', { app: catalogueImage(catalog, draft.image)?.name ?? '' })}
          error={errors.appArguments}
        >
          <Input
            className='font-mono'
            value={draft.appArguments}
            maxLength={workspaceTemplateLimits.appArguments}
            autoCapitalize='none'
            autoComplete='off'
            spellCheck={false}
            placeholder={exampleArguments}
            onChange={event => update({ appArguments: event.target.value })}
          />
        </SettingsField>
      ) : null}
      <EnvironmentField
        environment={draft.environment}
        error={errors.environment}
        onChange={environment => update({ environment })}
      />
      <SettingsField
        wide
        field='commandLine'
        label={t('command')}
        description={t(own ? 'commandOwnDescription' : 'commandDescription')}
        error={errors.commandLine}
      >
        <Input
          className='font-mono'
          value={draft.commandLine}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          placeholder={exampleCommand}
          onChange={event => update({ commandLine: event.target.value })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

/** What works without a choice. Each section starts collapsed and says what is set in it. */
export const OptionalSections = (props: SectionProps) => (
  <>
    <NetworkSection {...props} />
    <LimitsSection {...props} />
    <ScreenSection {...props} />
    <StartUpSection {...props} />
  </>
)
