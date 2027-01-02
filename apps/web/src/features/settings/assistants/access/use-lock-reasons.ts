import { useFormatter, useTranslations } from 'next-intl'
import { missingForRule, missingForShell, type MissingAccess } from '@/shared/model/settings/assistant-account'
import { ruleAllows, type AssistantArea, type AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import { usePermissionTexts } from '../../users/components/use-permission-texts'
import type { Bounds } from './assistant-areas-model'

/** Why an assistant cannot be given something: the administrator does not allow it, or the account itself cannot do it. */
export const useLockReasons = (bounds: Bounds | undefined) => {
  const t = useTranslations('settingsAssistants')
  const permissionTexts = usePermissionTexts()
  const format = useFormatter()

  const ofAccount = (missing: MissingAccess | undefined) => {
    if (!missing) return undefined
    if (missing.state === 'administrator') return t('why.administrator')
    const permissions = format.list(missing.permissions.map(permissionTexts.fullName), {
      type: missing.oneOf ? 'disjunction' : 'conjunction'
    })
    return t('why.permissions', { permissions })
  }
  const byAdministrator = (id: AssistantRuleId) =>
    bounds !== undefined && !ruleAllows(bounds.administrator.assistantRules, id)

  return {
    isLocked: (id: AssistantRuleId) => bounds !== undefined && !ruleAllows(bounds.most.assistantRules, id),
    ofRule: (id: AssistantRuleId) => {
      if (!bounds) return undefined
      return byAdministrator(id) ? t('own.locked') : ofAccount(missingForRule(id, bounds.account))
    },
    /** For an area of which nothing can be allowed. */
    ofArea: ({ rules }: AssistantArea) => {
      if (rules.every(({ id }) => byAdministrator(id))) return t('own.areaOff')
      return bounds && rules.every(({ id }) => missingForRule(id, bounds.account))
        ? t('own.areaNoAccess')
        : t('own.areaUnavailable')
    },
    /** Why not every shell command can be allowed. */
    ofShell: () => {
      if (!bounds || bounds.most.shell === 'any') return undefined
      const { shell } = bounds.administrator
      return shell === bounds.most.shell ? t(`own.shell.most.${shell}`) : ofAccount(missingForShell(bounds.account))
    }
  }
}
