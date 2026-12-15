'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { InlineUnitInput } from '@/components/ui/numeric-unit-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { accountPolicyLimits, type AccountPolicy } from '@/shared/model/settings/account-policy'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { GroupMembershipPicker } from '../../../components/group-membership-picker'
import {
  apiTokenExpiryOptions,
  idleTimeoutOptions,
  inactiveAccountOptions,
  mfaRequirementOptions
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
  /** `zeroLabel` shows instead of 0 for settings where 0 lifts the limit. */
  const numberInput = (key: NumberKey, unit: string, limits: Limits, zeroLabel?: string) => {
    if (loading) return <Skeleton className={controlSkeletonClassName} />
    const value = policy[key]
    return (
      <InlineUnitInput
        inputMode='numeric'
        unit={unit}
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
      <Skeleton className='h-5 w-9 rounded-full' />
    ) : (
      <Switch
        checked={policy[key]}
        onCheckedChange={checked => onPolicyChange({ [key]: checked })}
      />
    )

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
        title='Passwords'
        description='Checked when someone sets or resets a password. Existing passwords keep working.'
      >
        <SettingsField
          label='Minimum length'
          field='passwordMinimumLength'
          description='Long passphrases are stronger than short complex passwords.'
        >
          {numberInput('passwordMinimumLength', 'characters', passwordMinimumLengthLimits, 'No minimum')}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Sign-in protection'
        description='Limits repeated failed sign-ins. Blocked attempts are recorded in the audit log.'
      >
        <SettingsField
          label='Lock after failed attempts'
          field='lockoutAttempts'
          description='Per account and network address. A successful sign-in clears the count.'
        >
          {numberInput('lockoutAttempts', 'attempts', accountPolicyLimits.lockoutAttempts)}
        </SettingsField>
        <SettingsField
          label='Lockout window'
          field='lockoutWindowMinutes'
          description='Failed attempts older than this no longer count.'
        >
          {numberInput('lockoutWindowMinutes', 'minutes', accountPolicyLimits.lockoutWindowMinutes)}
        </SettingsField>
        <SettingsField
          label='Attempts per network address'
          field='sourceAttemptLimit'
          description='Across all accounts within the window. Slows down password guessing across many accounts.'
        >
          {numberInput('sourceAttemptLimit', 'attempts', accountPolicyLimits.sourceAttemptLimit)}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Multi-factor authentication'
        description='Users connect an authenticator app in their security preferences.'
      >
        <SettingsField
          label='Require for'
          field='mfaRequirement'
          description='Required users cannot turn MFA off. Users without it must set it up before they continue.'
        >
          {loading ? (
            <SegmentedControlPlaceholder options={mfaRequirementOptions} />
          ) : (
            <SegmentedControl
              aria-label='Require for'
              value={policy.mfaRequirement}
              options={mfaRequirementOptions}
              onValueChange={mfaRequirement => onPolicyChange({ mfaRequirement })}
            />
          )}
        </SettingsField>
        {policy.mfaRequirement === 'optional' ? null : (
          <SettingsField
            label='Setup grace period'
            field='mfaGraceDays'
            description='How long users can keep working before setup is required. 0 requires it at their next visit.'
          >
            {numberInput('mfaGraceDays', 'days', accountPolicyLimits.mfaGraceDays)}
          </SettingsField>
        )}
      </SettingsSection>

      <SettingsSection
        title='Sessions'
        description={
          <>
            Users see and end their own sessions in{' '}
            <ResourceLink href='/preferences/security'>Security preferences</ResourceLink>.
          </>
        }
      >
        <SettingsField
          label='Session lifetime'
          field='sessionLifetimeDays'
          description='Each visit extends the session to this long. Applies to new sign-ins and the next visit.'
        >
          {numberInput('sessionLifetimeDays', 'days', accountPolicyLimits.sessionLifetimeDays)}
        </SettingsField>
        <SettingsField
          label='Sign out when idle'
          field='sessionIdleTimeoutHours'
          description='Ends sessions with no page loads or actions for this long.'
        >
          {select('Sign out when idle', policy.sessionIdleTimeoutHours, idleTimeoutOptions, hours =>
            onPolicyChange({ sessionIdleTimeoutHours: hours as AccountPolicy['sessionIdleTimeoutHours'] })
          )}
        </SettingsField>
        <SettingsField
          label='Sessions per user'
          field='maxSessionsPerUser'
          description='Signing in beyond the limit ends that user’s least recently used session.'
        >
          {numberInput('maxSessionsPerUser', 'sessions', accountPolicyLimits.maxSessionsPerUser, 'Unlimited')}
        </SettingsField>
        <SettingsItem
          title='Sign out everyone'
          description={
            dirty
              ? 'Save or discard your changes first.'
              : 'Immediately ends every session and open viewer, including yours. API tokens keep working.'
          }
        >
          <Button
            type='button'
            variant='danger-ghost'
            size='sm'
            disabled={loading || dirty || !onSignOutEveryone}
            onClick={onSignOutEveryone}
          >
            Sign out everyone…
          </Button>
        </SettingsItem>
      </SettingsSection>

      <SettingsSection
        title='API tokens'
        description='Personal tokens for scripts and the public API. Group permissions decide who can create them.'
      >
        <SettingsField
          label='Longest token lifetime'
          field='apiTokenMaxExpiryDays'
          description='Existing tokens keep their expiry date.'
        >
          {select('Longest token lifetime', policy.apiTokenMaxExpiryDays, apiTokenExpiryOptions, days =>
            onPolicyChange({ apiTokenMaxExpiryDays: days as AccountPolicy['apiTokenMaxExpiryDays'] })
          )}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Users and groups'
        description='Defaults for new accounts and what people can change on their own profile.'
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
          label='Default groups'
          field='defaultGroupIds'
          description='Preselected when you create a user. Accounts created through the API without groups join them.'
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
          label='New users change their password'
          field='newUsersChangePassword'
          description='Asks for a new password at the first sign-in. Password resets by an administrator always ask.'
        >
          {toggle('newUsersChangePassword')}
        </SettingsField>
        <SettingsField
          label='Disable inactive accounts'
          field='disableInactiveAfterDays'
          description='Checked every hour and at sign-in. Administrator accounts are never disabled automatically.'
        >
          {select('Disable inactive accounts', policy.disableInactiveAfterDays, inactiveAccountOptions, days =>
            onPolicyChange({ disableInactiveAfterDays: days as AccountPolicy['disableInactiveAfterDays'] })
          )}
        </SettingsField>
        <SettingsField
          label='Users can change their profile photo'
          field='usersEditAvatar'
        >
          {toggle('usersEditAvatar')}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Reset'
        description='Return every value on this page to its built-in default.'
      >
        <SettingsItem
          title='Restore account policy defaults'
          description='Discards unsaved edits and immediately restores these rules for every account.'
        >
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={loading || !onRestore}
            onClick={onRestore}
          >
            Restore defaults…
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  )
}
