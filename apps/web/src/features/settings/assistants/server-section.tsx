import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { McpAddress, useMcpAddress } from '../security/ui/mcp-address'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const key = 'feature.mcp'

/** The feature of the MCP server. Turning it off stops nothing that runs, so unlike others it needs no question first. */
const useMcpServer = () => {
  const t = useTranslations('platformFeatures.update')
  const failureText = useFailureText()
  const router = useRouter()
  const { manifest: known, isLoading } = useFeatureFlags()
  const [saved, setSaved] = useState<FeatureFlagManifest | null>(null)
  const { pendingId, savedId, save } = useImmediateSave()
  // The answer of a change comes before the console has read the features again.
  const manifest = saved && saved.revision > (known?.revision ?? 0) ? saved : known
  const feature = manifest?.features.find(one => one.key === key)
  const missing = feature?.dependencies.some(
    dependency => !manifest?.features.find(one => one.key === dependency)?.enabled
  )

  const turn = async (enabled: boolean) => {
    if (!manifest) return
    try {
      await save(key, async () => {
        setSaved(
          unwrapActionResult(
            await updateFeatureFlagsAction({ revision: manifest.revision, changes: [{ key, enabled }] })
          )
        )
        router.refresh()
      })
    } catch (error) {
      router.refresh()
      toast({ title: t('failedTitle'), ...failureText.toastFields(error, t('failedFallback')), variant: 'danger' })
    }
  }

  return {
    loading: isLoading,
    enabled: feature?.enabled ?? false,
    works: feature?.effective ?? false,
    /** False while it cannot be turned on, because the installation or another feature does not let it. */
    available: Boolean(feature?.supported && (feature.enabled || !missing)),
    pending: pendingId === key,
    saved: savedId === key,
    turn
  }
}

export const ServerSection = ({ loading }: { loading: boolean }) => {
  const t = useTranslations('settingsAssistants.server')
  const server = useMcpServer()
  const address = useMcpAddress()
  const waiting = loading || server.loading

  const note = () => {
    if (waiting || (server.enabled && server.works)) return undefined
    if (server.available && !server.enabled) return t('off')
    return t.rich(server.enabled ? 'notWorking' : 'unavailable', {
      link: chunks => <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
    })
  }

  return (
    <SettingsSection
      title={t('title')}
      description={t.rich('description', {
        link: chunks => <ResourceLink href={pagePath('/automations/mcp')}>{chunks}</ResourceLink>
      })}
      actions={
        waiting ? (
          <Skeleton className='h-6 w-10 rounded-full' />
        ) : (
          <MutationSwitch
            aria-label={t('title')}
            feedback='before'
            checked={server.enabled}
            disabled={!server.available}
            pending={server.pending}
            success={server.saved}
            onCheckedChange={enabled => void server.turn(enabled)}
          />
        )
      }
    >
      <SettingsItem
        title={t('address')}
        description={note()}
      >
        <McpAddress
          address={address}
          copyLabel={t('copyAddress')}
        />
      </SettingsItem>
    </SettingsSection>
  )
}
