import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const key = 'feature.mcp'

/**
 * The feature of the MCP server. Turning it off stops nothing that runs, so unlike others it needs no question first.
 * Until the console knows the features, the server works as the page says.
 */
export const useMcpServer = (on: boolean) => {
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
    works: manifest ? (feature?.effective ?? false) : on,
    /** False while it cannot be turned on, because the installation or another feature does not let it. */
    available: Boolean(feature?.supported && (feature.enabled || !missing)),
    pending: pendingId === key,
    saved: savedId === key,
    turn
  }
}

export type McpServer = ReturnType<typeof useMcpServer>
