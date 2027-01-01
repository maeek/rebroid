'use client'

import { useTranslations } from 'next-intl'
import { allAreas } from '@/shared/permissions/access-areas'
import { levelIn } from '@/shared/permissions/access-levels'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { limitKeys } from '../model/limits'
import { useLimitText } from './limit-results'
import { usePermissionTexts } from './use-permission-texts'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

/** How far a user or a group gets in each area that it has anything in, and its limits. */
export const AccessDetails = ({
  administrator,
  permissions,
  quotas
}: {
  /** Has every permission and no limits, whatever the rest says. */
  administrator: boolean
  permissions: PermissionMap
  quotas: ResourceQuota
}) => {
  const t = useTranslations('settingsUsers')
  const texts = usePermissionTexts()
  const limitText = useLimitText()
  if (administrator) {
    return (
      <DataGridDetailsSection title={t('groupList.access')}>
        <p className='text-sm text-foreground-muted'>{t('permissionEditor.administrator.description')}</p>
      </DataGridDetailsSection>
    )
  }
  const areas = allAreas.filter(area => levelIn(area, permissions) !== 'none')
  return (
    <>
      <DataGridDetailsSection title={t('groupList.access')}>
        {areas.length > 0 ? (
          <DataGridDetailsFacts>
            {areas.map(area => (
              <DataGridDetailsFact
                key={area.id}
                label={t(`permissionArea.${area.id}.name`)}
              >
                {texts.level(area, permissions)}
              </DataGridDetailsFact>
            ))}
          </DataGridDetailsFacts>
        ) : (
          <p className='text-sm text-foreground-muted'>{t('permissionEditor.customNone')}</p>
        )}
      </DataGridDetailsSection>
      <DataGridDetailsSection title={t('limits.title')}>
        <DataGridDetailsFacts>
          {limitKeys.map(key => (
            <DataGridDetailsFact
              key={key}
              label={t(`limits.${key}.label`)}
            >
              {limitText(key, quotas[key])}
            </DataGridDetailsFact>
          ))}
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
    </>
  )
}
