import { useTranslations } from 'next-intl'
import { allAreas } from '@/shared/permissions/access-areas'
import { levelIn } from '@/shared/permissions/access-levels'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { fullPermissions } from '@/shared/permissions/permissions'
import { PermissionStrip } from './permission-strip'
import { usePermissionTexts } from './use-permission-texts'
import type { UserGroup } from '@/shared/contracts/auth-user'

/** The permissions of a group as marks, one below the other in a list, and its level in each area as words. */
export const GroupAccessCell = ({ group }: { group: UserGroup }) => {
  const t = useTranslations('settingsUsers')
  const texts = usePermissionTexts()
  const permissions = group.id === administratorsGroupId ? fullPermissions : group.permissions
  const levels = allAreas
    .filter(area => levelIn(area, permissions) !== 'none')
    .map(area =>
      t('permissionEditor.overview', {
        area: t(`permissionArea.${area.id}.name`),
        level: texts.level(area, permissions)
      })
    )
  const words = levels.join(', ') || t('permissionEditor.customNone')
  return (
    <span data-grid-hint={words}>
      <PermissionStrip
        areas={allAreas}
        permissions={permissions}
      />
      <span className='sr-only'>{words}</span>
    </span>
  )
}
