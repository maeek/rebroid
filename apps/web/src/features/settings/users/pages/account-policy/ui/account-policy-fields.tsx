'use client'

import {
  IconClock,
  IconDeviceMobileCheck,
  IconKey,
  IconLock,
  IconLogin2,
  IconRestore,
  IconUsers
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { accountPolicyLimits, type AccountPolicy } from '@/shared/model/settings/account-policy'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { pagePath } from '@/shared/navigation/path'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { GroupMembershipPicker } from '../../../components/group-membership-picker'
import {
  apiTokenExpiryOptions,
  idleTimeoutOptions,
  inactiveAccountOptions,
  mfaRequirements,
  type PolicyPeriod
} from '../account-policy-options'

type NumberKey = {
  [Key in keyof AccountPolicy]: AccountPolicy[Key] extends number ? Key : never
}[keyof AccountPolicy]
type BooleanKey = {
  [Key in keyof AccountPolicy]: AccountPolicy[Key] extends boolean ? Key : never
}[keyof AccountPolicy]

export type AccountPolicyGroup = { id: string; name: string; description: string }

type Limits = { readonly min: number; readonly max: number }

/** Number boxes and dropdowns share one width, so every row's control ends on the same edge. */
const controlWidthClassName = 'w-44'
const controlSkeletonClassName = 'touch-control h-9 w-44'

const clamp = (value: number, { min, max }: Limits) => Math.min(max, Math.max(min, value))

export const AccountPolicyFields = ({
  policy,
  groups,
  onPolicyChange,
  onSignOutEveryone,
  onRestore,
  dirty = false,
  loading = false
}: {
  policy: AccountPolicy
  groups: AccountPolicyGroup[]
  onPolicyChange: (patch: Partial<AccountPolicy>) => void
  onSignOutEveryone?: () => void
  onRestore?: () => void
  /** Unsaved edits block actions that leave the page. */
  dirty?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsUsers')
  const p = useTranslations('settingsUsers.accountPolicy')
  type Unit = 'characters' | 'attempts' | 'minutes' | 'days' | 'sessions'
  /** `zeroLabel` shows instead of 0 for settings where 0 lifts the limit. */
  const numberInput = (key: NumberKey, unit: Unit, limits: Limits, zeroLabel?: string) => {
    if (loading) return <Skeleton className={controlSkeletonClassName} />
    const value = policy[key]
    return (
      <NumberInput
        inputMode='numeric'
        unit={p(`units.${unit}`, { count: value })}
        min={zeroLabel ? 1 : limits.min}
        max={limits.max}
        step={1}
        placeholder={zeroLabel}
        value={zeroLabel && value === 0 ? '' : value}
        onChange={event => {
          const { value: text, valueAsNumber } = event.target
          if (zeroLabel && text.trim() === '') onPolicyChange({ [key]: 0 })
          else if (Number.isFinite(valueAsNumber)) onPolicyChange({ [key]: Math.trunc(valueAsNumber) })
        }}
        onBlur={() => onPolicyChange({ [key]: clamp(value, limits) })}
      />
    )
  }

  const toggle = (key: BooleanKey) =>
    loading ? (
      <Skeleton className='h-6 w-10 rounded-full' />
    ) : (
      <Switch
        checked={policy[key]}
        onCheckedChange={checked => onPolicyChange({ [key]: checked })}
      />
    )

  const periodLabel = ({ unit, count }: PolicyPeriod) => p(`period.${unit}`, { count })
  const afterPeriodLabel = ({ unit, count }: PolicyPeriod) => p(`afterPeriod.${unit}`, { count })
  const mfaRequirementOptions = mfaRequirements.map(value => ({ value, label: p(`mfa.options.${value}`) }))

  const select = (
    label: string,
    value: number,
    options: readonly { value: string; label: string }[],
    onValueChange: (value: number) => void
  ) =>
    loading ? (
      <Skeleton className={controlSkeletonClassName} />
    ) : (
      <Select
        value={String(value)}
        onValueChange={next => onValueChange(Number(next))}
      >
        <SelectTrigger
          aria-label={label}
          className={controlWidthClassName}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )

  return (
    <SettingsSections>
      <SettingsSection
        icon={<IconLock />}
        title={p('passwords.title')}
        description={p('passwords.description')}
      >
        <SettingsField
          label={p('passwords.minimumLength')}
          field='passwordMinimumLength'
        >
          {numberInput('passwordMinimumLength', 'characters', passwordMinimumLengthLimits, p('passwords.noMinimum'))}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        icon={<IconLogin2 />}
        title={p('signIn.title')}
        description={p('signIn.description')}
      >
        <SettingsField
          label={p('signIn.lockoutAttempts')}
          field='lockoutAttempts'
          description={p('signIn.lockoutAttemptsHint')}
        >
          {numberInput('lockoutAttempts', 'attempts', accountPolicyLimits.lockoutAttempts)}
        </SettingsField>
        <SettingsField
          label={p('signIn.lockoutWindow')}
          field='lockoutWindowMinutes'
          description={p('signIn.lockoutWindowHint')}
        >
          {numberInput('lockoutWindowMinutes', 'minutes', accountPolicyLimits.lockoutWindowMinutes)}
        </SettingsField>
        <SettingsField
          label={p('signIn.sourceAttemptLimit')}
          field='sourceAttemptLimit'
          description={p('signIn.sourceAttemptLimitHint')}
        >
          {numberInput('sourceAttemptLimit', 'attempts', accountPolicyLimits.sourceAttemptLimit)}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        icon={<IconDeviceMobileCheck />}
        title={p('mfa.title')}
        description={p('mfa.description')}
      >
        <SettingsField
          label={p('mfa.requireFor')}
          field='mfaRequirement'
          description={p('mfa.requireForHint')}
        >
          {loading ? (
            <SegmentedControlPlaceholder options={mfaRequirementOptions} />
          ) : (
            <SegmentedControl
              aria-label={p('mfa.requireFor')}
              value={policy.mfaRequirement}
              options={mfaRequirementOptions}
              onValueChange={mfaRequirement => onPolicyChange({ mfaRequirement })}
            />
          )}
        </SettingsField>
        {policy.mfaRequirement === 'optional' ? null : (
          <SettingsField
            label={p('mfa.gracePeriod')}
            field='mfaGraceDays'
            description={p('mfa.gracePeriodHint')}
          >
            {numberInput('mfaGraceDays', 'days', accountPolicyLimits.mfaGraceDays, p('mfa.atNextVisit'))}
          </SettingsField>
        )}
      </SettingsSection>

      <SettingsSection
        icon={<IconClock />}
        title={p('sessions.title')}
        description={p.rich('sessions.description', {
          link: chunks => <ResourceLink href={pagePath('/account/security')}>{chunks}</ResourceLink>
        })}
      >
        <SettingsField
          label={p('sessions.lifetime')}
          field='sessionLifetimeDays'
          description={p('sessions.lifetimeHint')}
        >
          {numberInput('sessionLifetimeDays', 'days', accountPolicyLimits.sessionLifetimeDays)}
        </SettingsField>
        <SettingsField
          label={p('sessions.idle')}
          field='sessionIdleTimeoutHours'
          description={p('sessions.idleHint')}
        >
          {select(
            p('sessions.idle'),
            policy.sessionIdleTimeoutHours,
            idleTimeoutOptions.map(option => ({ value: option.value, label: afterPeriodLabel(option.period) })),
            hours => onPolicyChange({ sessionIdleTimeoutHours: hours as AccountPolicy['sessionIdleTimeoutHours'] })
          )}
        </SettingsField>
        <SettingsField
          label={p('sessions.perUser')}
          field='maxSessionsPerUser'
          description={p('sessions.perUserHint')}
        >
          {numberInput('maxSessionsPerUser', 'sessions', accountPolicyLimits.maxSessionsPerUser, p('unlimited'))}
        </SettingsField>
        <SettingsItem
          title={p('signOutEveryone.title')}
          description={dirty ? p('signOutEveryone.dirty') : p('signOutEveryone.description')}
        >
          <Button
            type='button'
            variant='danger-ghost'
            size='sm'
            disabled={loading || dirty || !onSignOutEveryone}
            onClick={onSignOutEveryone}
          >
            {p('signOutEveryone.action')}
          </Button>
        </SettingsItem>
      </SettingsSection>

      <SettingsSection
        icon={<IconKey />}
        title={p('apiTokens.title')}
        description={p('apiTokens.description')}
      >
        <SettingsField
          label={p('apiTokens.maxExpiry')}
          field='apiTokenMaxExpiryDays'
          description={p('apiTokens.maxExpiryHint')}
        >
          {select(
            p('apiTokens.maxExpiry'),
            policy.apiTokenMaxExpiryDays,
            apiTokenExpiryOptions.map(option => ({ value: option.value, label: periodLabel(option.period) })),
            days => onPolicyChange({ apiTokenMaxExpiryDays: days as AccountPolicy['apiTokenMaxExpiryDays'] })
          )}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        icon={<IconUsers />}
        title={p('usersGroups.title')}
        description={p('usersGroups.description')}
      >
        <SettingsField
          label={t('accountPolicy.defaultLanguage.label')}
          field='defaultLocale'
          description={t('accountPolicy.defaultLanguage.description')}
        >
          {loading ? (
            <Skeleton className={controlSkeletonClassName} />
          ) : (
            <LanguageSelect
              value={policy.defaultLocale}
              onValueChange={defaultLocale => onPolicyChange({ defaultLocale })}
              className={controlWidthClassName}
            />
          )}
        </SettingsField>
        <SettingsField
          label={p('usersGroups.defaultGroups')}
          field='defaultGroupIds'
          description={p('usersGroups.defaultGroupsHint')}
          wide
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-full' />
          ) : (
            <GroupMembershipPicker
              groups={groups}
              selectedGroupIds={policy.defaultGroupIds}
              onChange={defaultGroupIds => onPolicyChange({ defaultGroupIds })}
            />
          )}
        </SettingsField>
        <SettingsField
          label={p('usersGroups.newUsersChangePassword')}
          field='newUsersChangePassword'
          description={p('usersGroups.newUsersChangePasswordHint')}
        >
          {toggle('newUsersChangePassword')}
        </SettingsField>
        <SettingsField
          label={p('usersGroups.disableInactive')}
          field='disableInactiveAfterDays'
          description={p('usersGroups.disableInactiveHint')}
        >
          {select(
            p('usersGroups.disableInactive'),
            policy.disableInactiveAfterDays,
            inactiveAccountOptions.map(option => ({ value: option.value, label: afterPeriodLabel(option.period) })),
            days => onPolicyChange({ disableInactiveAfterDays: days as AccountPolicy['disableInactiveAfterDays'] })
          )}
        </SettingsField>
        <SettingsField
          label={p('usersGroups.editAvatar')}
          field='usersEditAvatar'
        >
          {toggle('usersEditAvatar')}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        icon={<IconRestore />}
        title={p('reset.title')}
        description={p('reset.description')}
      >
        <SettingsItem
          title={p('reset.restoreTitle')}
          description={p('reset.restoreDescription')}
        >
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={loading || !onRestore}
            onClick={onRestore}
          >
            {p('reset.action')}
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  )
}
