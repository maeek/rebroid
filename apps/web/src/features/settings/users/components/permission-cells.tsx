import { createContext, useContext, useId } from 'react'
import { IconCheck, IconMinus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { setPermissionDecision } from '../model/permission-access'
import type { EffectiveAccess, EffectivePermissionDecision } from '@/shared/permissions/effective-access'
import type { permissionDefinitions, PermissionMap } from '@/shared/permissions/permissions'
import type { DataGridCellContext } from '@/shared/ui/data-grid/data-grid-features'

type PermissionDefinition = (typeof permissionDefinitions)[number]

const PermissionSetting = ({
  permission,
  permissions,
  disabled,
  onChange
}: {
  permission: PermissionDefinition
  permissions: PermissionMap
  disabled: boolean
  onChange: (permissions: PermissionMap) => void
}) => {
  const t = useTranslations('settingsUsers')
  const labelId = useId()
  const overridden = permissions[permission.id] !== undefined
  let setting = 'unset'
  if (overridden) setting = permissions[permission.id] ? 'allow' : 'deny'

  return (
    <div className='min-w-0'>
      <span
        id={`${labelId}-description`}
        className='sr-only'
      >
        {t(`permission.${permission.id}.description`)}
      </span>
      <Select
        value={setting}
        disabled={disabled}
        onValueChange={value => onChange(setPermissionDecision(permissions, permission.id, value))}
      >
        <SelectTrigger
          className='w-full'
          aria-label={t('permissionEditor.set', { name: t(`permission.${permission.id}.name`) })}
          aria-describedby={`${labelId}-description`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='unset'>{t('permissionEditor.unset')}</SelectItem>
          <SelectItem value='allow'>{t('permissionEditor.allow')}</SelectItem>
          <SelectItem value='deny'>{t('permissionEditor.deny')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

const PermissionEffectiveAccess = ({ decision }: { decision?: EffectivePermissionDecision }) => {
  const t = useTranslations('settingsUsers.permissionEditor')
  const enabled = decision?.allowed ?? false
  return (
    <div className='grid gap-1'>
      <span className='flex items-center gap-1.5 text-sm'>
        {enabled ? (
          <IconCheck
            aria-hidden='true'
            className='size-4 text-success'
          />
        ) : (
          <IconMinus
            aria-hidden='true'
            className='size-4 text-foreground-muted'
          />
        )}
        {enabled ? t('granted') : t('notGranted')}
      </span>
      <span className='truncate text-xs text-foreground-muted'>
        {decision ? t('fromGroup', { group: decision.groupName }) : t('noGroup')}
      </span>
    </div>
  )
}

type PermissionEditorContextValue = {
  permissions: PermissionMap
  decisions: EffectiveAccess['decisions']
  disabled: boolean
  onChange?: (permissions: PermissionMap) => void
}
export const PermissionEditorContext = createContext<PermissionEditorContextValue | null>(null)
const usePermissionEditor = () => {
  const context = useContext(PermissionEditorContext)
  if (!context) throw new Error('Permission cells require an editor context.')
  return context
}
export const PermissionIdentityCell = ({ row }: DataGridCellContext<PermissionDefinition, unknown>) => {
  const t = useTranslations('settingsUsers.permission')
  return (
    <div className='grid gap-1'>
      <span className='flex min-w-0 font-normal'>
        <DraftFieldLabel field={['permissions', row.original.id]}>
          <span className='block truncate'>{t(`${row.original.id}.name`)}</span>
        </DraftFieldLabel>
      </span>
      <span className='truncate text-xs text-foreground-muted'>{t(`${row.original.id}.description`)}</span>
    </div>
  )
}
export const PermissionEffectiveCell = ({ row }: DataGridCellContext<PermissionDefinition, unknown>) => {
  const { decisions } = usePermissionEditor()
  return <PermissionEffectiveAccess decision={decisions[row.original.id]} />
}
export const PermissionSettingCell = ({ row }: DataGridCellContext<PermissionDefinition, unknown>) => {
  const { permissions, disabled, onChange } = usePermissionEditor()
  if (!onChange) return null
  return (
    <PermissionSetting
      permission={row.original}
      permissions={permissions}
      disabled={disabled}
      onChange={onChange}
    />
  )
}
