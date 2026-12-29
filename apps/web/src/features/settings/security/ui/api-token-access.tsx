'use client'

import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  accessOfScopes,
  offeredLevels,
  tokenAccessGroups,
  tokenPresets,
  type TokenAccess,
  type TokenPreset
} from '@/shared/model/settings/token-access'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

export type TokenPresetChoice = TokenPreset | 'custom'

export const accessOfPreset = (preset: TokenPresetChoice): TokenAccess =>
  preset === 'custom' ? {} : tokenPresets[preset]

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
  const groups = tokenAccessGroups
    .map(({ id, areas }) => ({
      id,
      areas: areas
        .map(area => ({ id: area.id, levels: offeredLevels(area, offered) }))
        .filter(({ levels }) => levels.length > 0)
    }))
    .filter(({ areas }) => areas.length > 0)

  return (
    <div className='grid min-w-0 gap-5'>
      <div className='grid min-w-0 gap-2'>
        <h3 className='text-sm font-medium touch:text-base/6'>{t('preset')}</h3>
        <SegmentedControl
          aria-label={t('preset')}
          value={preset}
          options={presets.map(value => ({ value, label: t(`presets.${value}.name`) }))}
          onValueChange={next => onChange(next, accessOfPreset(next))}
        />
        <p className='text-sm text-foreground-muted'>{t(`presets.${preset}.description`)}</p>
      </div>
      {groups.map(group => (
        <section
          key={group.id}
          aria-label={t(`groups.${group.id}`)}
          className='grid min-w-0 gap-1'
        >
          <h3 className='text-sm font-medium touch:text-base/6'>{t(`groups.${group.id}`)}</h3>
          <div className='divide-y divide-surface-border/45'>
            {group.areas.map(({ id, levels }) => (
              <div
                key={id}
                className='flex min-w-0 items-center justify-between gap-4 py-2'
              >
                <div className='min-w-0'>
                  <p className='text-sm touch:text-base/6'>{t(`areas.${id}.name`)}</p>
                  <p className='text-sm text-foreground-muted'>{t(`areas.${id}.description`)}</p>
                </div>
                <Select
                  value={access[id] ?? 'none'}
                  onValueChange={level => onChange('custom', { ...access, [id]: level === 'none' ? undefined : level })}
                >
                  <SelectTrigger
                    aria-label={t(`areas.${id}.name`)}
                    className='w-40 shrink-0 sm:w-48'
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
