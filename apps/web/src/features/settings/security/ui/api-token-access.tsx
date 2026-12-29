'use client'

import { IconAdjustmentsHorizontal, IconEye, IconGitBranch, IconSparkles } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  accessOfScopes,
  offeredLevels,
  scopesOfAccess,
  tokenAccessGroups,
  tokenPresets,
  type TokenAccess,
  type TokenPreset
} from '@/shared/model/settings/token-access'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

export type TokenPresetChoice = TokenPreset | 'custom'

const presetIcons = {
  custom: IconAdjustmentsHorizontal,
  assistant: IconSparkles,
  automation: IconGitBranch,
  monitoring: IconEye
} satisfies Record<TokenPresetChoice, unknown>

export const accessOfPreset = (preset: TokenPresetChoice): TokenAccess =>
  preset === 'custom' ? {} : tokenPresets[preset]

/** The areas that an account may give away, and the levels of each. */
export const offeredGroups = (offered: readonly ApiTokenScope[]) =>
  tokenAccessGroups
    .map(({ id, areas }) => ({
      id,
      areas: areas
        .map(area => ({ id: area.id, levels: offeredLevels(area, offered) }))
        .filter(({ levels }) => levels.length > 0)
    }))
    .filter(({ areas }) => areas.length > 0)

/** What a new token may do: a starting point, then a level for each area that the account may give away. */
export const ApiTokenAccessFields = ({
  preset,
  access,
  offered,
  onChange
}: {
  preset: TokenPresetChoice
  access: TokenAccess
  offered: readonly ApiTokenScope[]
  onChange: (preset: TokenPresetChoice, access: TokenAccess) => void
}) => {
  const t = useTranslations('settingsSecurity.apiTokens.access')
  const presets: TokenPresetChoice[] = ['custom', ...(Object.keys(tokenPresets) as TokenPreset[])]
  const groups = offeredGroups(offered)
  const wide = groups.length > 2
  const scopes = scopesOfAccess(access)

  return (
    <div className='@container/token grid min-w-0 gap-6'>
      <div className='grid min-w-0 gap-3'>
        <h3 className='text-sm font-medium touch:text-base/6'>{t('preset')}</h3>
        <ChoiceTiles
          label={t('preset')}
          value={preset}
          options={presets.map(value => {
            const Icon = presetIcons[value]
            return {
              value,
              title: t(`presets.${value}.name`),
              detail: t(`presets.${value}.description`),
              leading: <Icon />
            }
          })}
          // What was chosen so far stays when a person goes on by hand.
          onValueChange={next => onChange(next, next === 'custom' ? access : accessOfPreset(next))}
          className='@min-[34rem]/token:grid-cols-2 @min-[56rem]/token:grid-cols-4'
        />
      </div>
      <div
        className={cn(
          'grid min-w-0 gap-x-10 gap-y-5 @min-[44rem]/token:grid-cols-2 @min-[44rem]/token:grid-rows-[auto_1fr]',
          wide && '@min-[62rem]/token:grid-cols-3'
        )}
      >
        {groups.map(group => (
          <section
            key={group.id}
            aria-label={t(`groups.${group.id}`)}
            // The first group is the longest: what follows fills the room beside it.
            className='grid min-w-0 content-start gap-1 @min-[44rem]/token:first:row-span-2'
          >
            <h3 className='text-sm font-medium touch:text-base/6'>{t(`groups.${group.id}`)}</h3>
            <div className='divide-y divide-surface-border/45'>
              {group.areas.map(({ id, levels }) => (
                <div
                  key={id}
                  className='flex min-w-0 items-center justify-between gap-4 py-2'
                >
                  <div className='grid min-w-0 gap-0.5'>
                    <p className='text-sm touch:text-base/6'>{t(`areas.${id}.name`)}</p>
                    <p className='text-xs leading-4 text-foreground-muted touch:text-sm/5'>
                      {t(`areas.${id}.description`)}
                    </p>
                  </div>
                  <Select
                    value={access[id] ?? 'none'}
                    onValueChange={level =>
                      onChange('custom', { ...access, [id]: level === 'none' ? undefined : level })
                    }
                  >
                    <SelectTrigger
                      aria-label={t(`areas.${id}.name`)}
                      // What the token may do stands out from what it may not.
                      className={cn('w-44 shrink-0', access[id] === undefined && 'text-foreground-muted')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='none'>{t('levels.none')}</SelectItem>
                      {levels.map(level => (
                        <SelectItem
                          key={level}
                          value={level}
                        >
                          {t(`levels.${level}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </section>
        ))}
        {scopes.length > 0 ? (
          <p
            className={cn(
              'min-w-0 self-end text-xs leading-5 text-foreground-muted touch:text-sm/5',
              wide && '@min-[44rem]/token:col-span-2'
            )}
          >
            {t.rich('scopes', { scopes: () => <span className='font-mono break-words'>{scopes.join(', ')}</span> })}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** What a token in the list may do, in the words of the form that makes one. */
export const ApiTokenAccessSummary = ({ scopes }: { scopes: readonly ApiTokenScope[] }) => {
  const t = useTranslations('settingsSecurity.apiTokens.access')
  const { access, other } = accessOfScopes(scopes)
  const areas = tokenAccessGroups.flatMap(group => group.areas.map(area => area.id))
  return (
    <ul className='flex flex-wrap gap-x-4 gap-y-1 text-foreground'>
      {areas.map(id => {
        const level = access[id]
        return level ? (
          <li key={id}>{t('summary', { area: t(`areas.${id}.name`), level: t(`levels.${level}`) })}</li>
        ) : null
      })}
      {other.map(scope => (
        <li
          key={scope}
          className='font-mono'
        >
          {scope}
        </li>
      ))}
    </ul>
  )
}
