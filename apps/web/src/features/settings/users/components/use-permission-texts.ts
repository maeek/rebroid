import { useFormatter, useTranslations } from 'next-intl'
import { featurePresentations } from '@/shared/capabilities'
import { areaOf, rulesOf, type AccessArea } from '@/shared/permissions/access-areas'
import { decisionOf, levelIn } from '@/shared/permissions/access-levels'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionId, PermissionMap } from '@/shared/permissions/permissions'

/** How many permissions the sentence of an area names before it counts the rest. */
const namedPermissions = 4

/** How the console names permissions and says in words what an area comes to. */
export const usePermissionTexts = () => {
  const t = useTranslations('settingsUsers')
  const featureNames = useTranslations('platformFeatures.names')
  const format = useFormatter()

  const name = (id: PermissionId) => t(`permission.${id}.name`)
  const fullName = (id: PermissionId) =>
    t('permissionEditor.fullName', { area: t(`permissionArea.${areaOf(id)}.name`), name: name(id) })

  return {
    name,
    description: (id: PermissionId) => t(`permission.${id}.description`),
    /** For a permission that stands outside its area. */
    fullName,
    names: (ids: readonly PermissionId[]) => format.list(ids.map(name)),
    /** What a permission needs one of. Those of another area are named with it. */
    oneOf: (ids: readonly PermissionId[], neededBy: PermissionId) =>
      format.list(
        ids.map(id => (areaOf(id) === areaOf(neededBy) ? name(id) : fullName(id))),
        { type: 'disjunction' }
      ),
    features: (keys: readonly FeatureFlagKey[]) =>
      format.list(keys.map(key => featureNames(featurePresentations[key].name))),
    level: (area: AccessArea, permissions: PermissionMap) => t(`permissionEditor.level.${levelIn(area, permissions)}`),
    /** One sentence about what an area allows. */
    summary: (area: AccessArea, permissions: PermissionMap) => {
      const level = levelIn(area, permissions)
      // Every level that an area has comes with its sentence; `permissions.spec.ts` checks it.
      if (level !== 'custom')
        return t(`permissionArea.${area.id}.summary.${level}` as 'permissionArea.android.summary.none')
      const ids = rulesOf(area).map(rule => rule.id)
      const granted = ids.filter(id => decisionOf(permissions, id) === 'allow')
      const denied = ids.filter(id => decisionOf(permissions, id) === 'deny').length
      const listed = granted.slice(0, namedPermissions).map(name)
      const more = granted.length - listed.length
      if (more > 0) listed.push(t('permissionEditor.more', { count: more }))
      const parts = [
        granted.length > 0
          ? t('permissionEditor.custom', { granted: granted.length, count: ids.length, names: format.list(listed) })
          : t('permissionEditor.customNone')
      ]
      if (denied > 0) parts.push(t('permissionEditor.denied', { count: denied }))
      return parts.join(' · ')
    }
  }
}
