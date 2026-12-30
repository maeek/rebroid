'use client'

import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFieldModified } from '@/components/ui/field-changes'
import { EgressRouteFields } from '@/shared/ui/network/egress-route-editor'
import { NetworkAccessFields, type DestinationRules } from '@/shared/ui/network/network-access-editor'
import { SettingsSection } from '@/shared/ui/settings/settings-layout'
import { addLocalNetworks, hasInternet, localNetworkProblem } from './template-draft'
import type { EditorForm } from './editor-form'

const shortLabel = (entry: string) => (entry.length > 40 ? `${entry.slice(0, 40)}…` : entry)

/** The list takes addresses of local networks only: the access mode decides about the internet. */
const useLocalNetworkRules = (): DestinationRules => {
  const t = useTranslations('workspaceTemplates.networks')
  const max = workspaceTemplateLimits.localNetworks
  const add: DestinationRules['add'] = (current, input) => {
    const result = addLocalNetworks(current, input)
    if ('networks' in result) return { destinations: result.networks }
    const { code, entry } = result.problem
    return { error: t(code, { entry: shortLabel(entry), max }) }
  }
  return {
    max,
    add,
    check: entry => {
      const problem = localNetworkProblem(entry)
      return problem ? t(problem.code, { entry: shortLabel(entry), max }) : undefined
    },
    replace: entries => (entries.length > 0 ? add([], entries.join(' ')) : { destinations: [] })
  }
}

const AccessModeSection = ({ form: { draft, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor.networkAccess')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <NetworkAccessFields
        mode={draft.access}
        onModeChange={access => update({ access })}
        destinations={draft.localNetworks}
        onDestinationsChange={localNetworks => update({ localNetworks })}
        entry={draft.localEntry}
        onEntryChange={localEntry => update({ localEntry })}
        error={errors.localEntry ?? errors.localNetworks}
        rules={useLocalNetworkRules()}
        approvedDescription={t('approved')}
        entryDescription={{ approved: t('entryApproved'), internet: t('entryInternet') }}
      />
    </SettingsSection>
  )
}

const InternetRouteSection = ({ form: { draft, gateways, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor.internetRoute')
  const tRoute = useTranslations('sharedUi.egressRoute')
  const router = useRouter()
  const changed = useFieldModified('egressGatewayId')
  return (
    <SettingsSection
      title={tRoute('title')}
      description={t('description')}
    >
      <EgressRouteFields
        route={null}
        value={draft.egressGatewayId}
        onChange={egressGatewayId => update({ egressGatewayId })}
        editable
        canManageGateways
        changed={changed}
        gateways={{
          options: [...(gateways ?? [])],
          loading: gateways === undefined,
          error: gateways === null ? t('loadFailed') : undefined,
          retry: () => router.refresh()
        }}
        error={errors.egressGatewayId}
      />
    </SettingsSection>
  )
}

/** Where the containers may connect, with the editors that devices use. */
export const NetworkSections = ({ form }: { form: EditorForm }) => (
  <>
    <AccessModeSection form={form} />
    {hasInternet(form.draft) && (form.egressRouting || form.draft.egressGatewayId !== null) ? (
      <InternetRouteSection form={form} />
    ) : null}
  </>
)
