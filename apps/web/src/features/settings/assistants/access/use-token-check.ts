import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { featurePresentations } from '@/shared/capabilities'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import {
  assistantRuleIds,
  ruleAllows,
  type AssistantRuleId,
  type AssistantRules
} from '@/shared/model/settings/assistant-rules'
import {
  checkAssistantRule,
  checkAssistantShell,
  summarizeTokenChecks,
  type AssistantToken,
  type AssistantTokenCheck
} from '@/shared/model/settings/assistant-token-check'
import { usePermissionTexts } from '../../users/components/use-permission-texts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { AccessMark } from '@/shared/ui/rule-areas/access-strip'

/**
 * The token that somebody checks, and what the page says about it. Without one everything allowed works. Texts speak to
 * the person where the tokens are their own.
 */
export const useTokenCheck = (tokens: readonly AssistantToken[], ownTokens: boolean) => {
  const t = useTranslations('settingsAssistants')
  const featureNames = useTranslations('platformFeatures.names')
  const permissionTexts = usePermissionTexts()
  const format = useFormatter()
  const { manifest, isFeatureEnabled } = useFeatureFlags()
  const [tokenId, setTokenId] = useState<string>()
  const token = tokens.find(({ id }) => id === tokenId)
  // While the features cannot be read, nothing is called off.
  const isFeatureOff = (key: FeatureFlagKey) => manifest !== null && !isFeatureEnabled(key)

  const check = (id: AssistantRuleId) => (token ? checkAssistantRule(id, token, isFeatureOff) : undefined)

  /** Why something allowed does not work with the token. */
  const reason = (result: AssistantTokenCheck | undefined) => {
    if (!token || !result || result.state === 'works') return undefined
    const owner = token.owner.name
    const self = String(ownTokens)
    if (result.state === 'token') return t('why.token', { scope: result.scope })
    if (result.state === 'owner') {
      const permissions = format.list(result.permissions.map(permissionTexts.fullName), {
        type: result.oneOf ? 'disjunction' : 'conjunction'
      })
      return t('why.owner', { self, owner, permissions })
    }
    if (result.state === 'feature') return t('why.feature')
    if (result.state === 'administrator') return t('why.administrator', { self, owner })
    return t('why.account', { owner })
  }

  return {
    token,
    selectToken: setTokenId,
    isFeatureOff,
    featureName: (key: FeatureFlagKey) => featureNames(featurePresentations[key].name),
    shell: token && checkAssistantShell(token),
    reasonOf: (id: AssistantRuleId) => reason(check(id)),
    reason,
    markOf: (rules: AssistantRules, id: AssistantRuleId): AccessMark => {
      if (!ruleAllows(rules, id)) return 'off'
      return (check(id)?.state ?? 'works') === 'works' ? 'works' : 'held'
    },
    summary: (rules: AssistantRules, ids: readonly AssistantRuleId[] = assistantRuleIds) =>
      summarizeTokenChecks(ids, rules, check)
  }
}

export type TokenCheck = ReturnType<typeof useTokenCheck>
