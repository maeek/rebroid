import { useId, type ReactNode } from 'react'
import { IconBan, IconCheck, IconDots, IconMinus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/hint'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  decisionOf,
  missingNeeds,
  type PermissionDecision,
  type PermissionEffect
} from '@/shared/permissions/access-levels'
import { usePermissionTexts } from './use-permission-texts'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionRule } from '@/shared/permissions/access-areas'
import type { EffectivePermissionDecision } from '@/shared/permissions/effective-access'
import type { PermissionId, PermissionMap } from '@/shared/permissions/permissions'

type RowProps = {
  rule: PermissionRule
  permissions: PermissionMap
  effect: PermissionEffect
  /** Features of its own that are off, when the area does not say so already. */
  featuresOff: readonly FeatureFlagKey[]
}

const RowFrame = ({
  rule,
  title,
  descriptionId,
  notes,
  children
}: {
  rule: PermissionRule
  title: ReactNode
  descriptionId?: string
  notes?: ReactNode
  children: ReactNode
}) => {
  const t = useTranslations('settingsUsers')
  return (
    <li
      data-permission={rule.id}
      className='flex min-w-0 items-start justify-between gap-4 py-2.5'
    >
      <div className='grid min-w-0 flex-1 gap-0.5'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm/6'>
          {title}
          {rule.caution ? <Badge>{t(`permissionEditor.caution.${rule.caution}`)}</Badge> : null}
        </div>
        <p
          id={descriptionId}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {t(`permission.${rule.id}.description`)}
        </p>
        {notes}
      </div>
      <div className='flex shrink-0 items-center gap-1'>{children}</div>
    </li>
  )
}

const FeatureNote = ({ features }: { features: readonly FeatureFlagKey[] }) => {
  const t = useTranslations('settingsUsers.permissionEditor')
  const texts = usePermissionTexts()
  if (features.length === 0) return null
  return <Hint>{t('featureOffHint', { features: texts.features(features) })}</Hint>
}

/** One permission of a group: on or off, and Deny in its menu. */
export const PermissionSetting = ({
  rule,
  permissions,
  featuresOff,
  modified,
  disabled,
  onDecide
}: Omit<RowProps, 'effect'> & {
  modified?: boolean
  disabled: boolean
  onDecide: (id: PermissionId, decision: PermissionDecision) => void
}) => {
  const t = useTranslations('settingsUsers.permissionEditor')
  const texts = usePermissionTexts()
  const id = useId()
  const decision = decisionOf(permissions, rule.id)
  const missing = decision === 'allow' ? missingNeeds(permissions, rule.id) : []
  const name = texts.name(rule.id)
  const hasNotes = decision === 'deny' || missing.length > 0 || featuresOff.length > 0
  return (
    <RowFrame
      rule={rule}
      descriptionId={`${id}-description`}
      title={
        <label
          htmlFor={id}
          className='min-w-0'
        >
          <DraftFieldLabel modified={modified}>{name}</DraftFieldLabel>
        </label>
      }
      notes={
        hasNotes && (
          <div id={`${id}-notes`}>
            {decision === 'deny' ? <Hint className='text-foreground'>{t('deniedHere')}</Hint> : null}
            {missing.length > 0 ? (
              <Hint
                className='text-foreground'
                actions={
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    disabled={disabled}
                    onClick={() => onDecide(missing[0], 'allow')}
                  >
                    {t('turnOn')}
                  </Button>
                }
              >
                {t('missingInGroup', { names: texts.oneOf(missing, rule.id) })}
              </Hint>
            ) : null}
            <FeatureNote features={featuresOff} />
          </div>
        )
      }
    >
      <Switch
        id={id}
        checked={decision === 'allow'}
        disabled={disabled}
        aria-describedby={cn(`${id}-description`, hasNotes && `${id}-notes`)}
        onCheckedChange={checked => onDecide(rule.id, checked ? 'allow' : 'unset')}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            disabled={disabled}
            aria-label={t('options', { name })}
          >
            <IconDots className='size-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem onSelect={() => onDecide(rule.id, decision === 'deny' ? 'unset' : 'deny')}>
            <IconBan className='size-4' />
            {decision === 'deny' ? t('stopDenying') : t('deny')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </RowFrame>
  )
}

const effectIcons = { allowed: IconCheck, ineffective: IconMinus, denied: IconBan, notAllowed: IconMinus } as const

/** One permission of a user: what it comes to, and which groups decided it. */
export const PermissionOutcome = ({
  rule,
  permissions,
  effect,
  featuresOff,
  decision
}: RowProps & { decision?: EffectivePermissionDecision }) => {
  const t = useTranslations('settingsUsers.permissionEditor')
  const texts = usePermissionTexts()
  const Icon = effectIcons[effect]
  const missing = effect === 'ineffective' ? missingNeeds(permissions, rule.id) : []
  let source = t('noGroupGrants')
  if (decision) source = t('from', { group: decision.groupName })
  if (decision?.overruled) {
    source = t(decision.allowed ? 'overruledDeny' : 'overruledGrant', {
      group: decision.groupName,
      overruled: decision.overruled
    })
  }
  return (
    <RowFrame
      rule={rule}
      title={<span className='min-w-0'>{texts.name(rule.id)}</span>}
      notes={
        <>
          <Hint>{source}</Hint>
          {missing.length > 0 ? (
            <Hint className='text-foreground'>{t('missing', { names: texts.oneOf(missing, rule.id) })}</Hint>
          ) : null}
          <FeatureNote features={featuresOff} />
        </>
      }
    >
      <span
        className={
          effect === 'allowed'
            ? 'flex items-center gap-1.5 text-sm/6'
            : 'flex items-center gap-1.5 text-sm/6 text-foreground-muted'
        }
      >
        <Icon
          aria-hidden='true'
          className={effect === 'allowed' ? 'size-4 text-success' : 'size-4'}
        />
        {t(`state.${effect}`)}
      </span>
    </RowFrame>
  )
}
