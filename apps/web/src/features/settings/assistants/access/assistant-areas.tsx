import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Hint } from '@/components/ui/hint'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { featurePresentations } from '@/shared/capabilities'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { shellRules, type AccessRules } from '@/shared/model/settings/access-rules'
import {
  assistantRuleIds,
  ruleAllows,
  withAssistantLevel,
  withAssistantRule,
  type AssistantArea,
  type AssistantLevel,
  type AssistantRuleId,
  type AssistantRules
} from '@/shared/model/settings/assistant-rules'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ActionSetting } from '@/shared/ui/rule-areas/action-setting'
import { AreaRow } from '@/shared/ui/rule-areas/area-row'
import { useAreaSearch } from '@/shared/ui/rule-areas/use-area-search'
import { SearchField } from '@/shared/ui/search-field'
import { StateView } from '@/shared/ui/state-view'
import {
  effectiveDraft,
  isShellArea,
  levelsWithin,
  pageAreas,
  settledRules,
  shellMarks,
  type Bounds
} from './assistant-areas-model'
import { useLockReasons } from './use-lock-reasons'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { AssistantAccess } from '@/shared/model/settings/assistant-access'
import type { PageAreaId } from '@/shared/ui/rule-areas/area-icons'

/** Every area with its level and, once open, its actions. What cannot be allowed is locked and says why. */
export const AssistantAreas = ({
  draft,
  saved,
  bounds,
  administrator,
  disabled,
  loading,
  shellCommands = [],
  shellLists,
  onChange
}: {
  draft: AssistantAccess
  saved: AssistantAccess
  /** For one assistant. The limit for all has none. */
  bounds?: Bounds
  /** Whether the person may open the page of the features. */
  administrator: boolean
  disabled: boolean
  loading: boolean
  /** The listed commands, which the search finds too. */
  shellCommands?: readonly string[]
  shellLists?: ReactNode
  onChange: (draft: Partial<AssistantAccess>) => void
}) => {
  const t = useTranslations('settingsAssistants')
  const featureNames = useTranslations('platformFeatures.names')
  const { manifest, isFeatureEnabled } = useFeatureFlags()
  const lock = useLockReasons(bounds)
  const reasonId = useId()
  const search = useAreaSearch()
  const [announcement, setAnnouncement] = useState('')
  const own = bounds !== undefined
  const effective = effectiveDraft(draft, bounds)
  const effectiveSaved = effectiveDraft(saved, bounds)
  const { assistantRules: rules, shell } = effective
  // While the features cannot be read, nothing is called off.
  const isFeatureOff = (key: FeatureFlagKey) => manifest !== null && !isFeatureEnabled(key)

  const rowOf = (id: PageAreaId) => ({
    id,
    open: !loading && search.isOpen(id),
    onToggle: () => search.toggle(id),
    disabled,
    loading
  })

  const shellArea = () => {
    if (!search.areaMatches('shell') && !search.matches(...shellCommands)) return null
    const limit = lock.ofShell()
    const most = bounds?.most.shell ?? 'any'
    return (
      <AreaRow<AccessRules['shell']>
        {...rowOf('shell')}
        key='shell'
        summary={limit ?? t('area.shell.description')}
        marks={shellMarks(shell)}
        level={shell}
        options={shellRules.map(value => ({
          value,
          label: t(`shell.options.${value}`),
          disabled: shellRules.indexOf(value) > shellRules.indexOf(most)
        }))}
        // What holds already is no change, as for the other areas.
        onLevelChange={next => onChange({ shell: next === effectiveSaved.shell ? saved.shell : next })}
        limited={limit !== undefined}
        modified={shell !== effectiveSaved.shell}
      >
        <Hint>{own && shell !== 'any' ? t(`own.shell.hints.${shell}`) : t(`shell.hints.${shell}`)}</Hint>
        {shell === 'listed' ? shellLists : null}
      </AreaRow>
    )
  }

  const ruleArea = (area: AssistantArea) => {
    const shown = search.shownRules(area)
    if (shown.length === 0) return null
    const name = t(`area.${area.id}.name`)
    const first = area.rules[0].id
    const { level, levels } = levelsWithin(area, draft, bounds)
    const allowable = area.rules.filter(({ id }) => !lock.isLocked(id)).length
    const limited = allowable < area.rules.length
    const featureOff = area.feature !== undefined && isFeatureOff(area.feature)
    const allowed = area.rules.filter(({ id }) => ruleAllows(rules, id)).length

    const summary = () => {
      if (allowable === 0) return lock.ofArea(area)
      const limit = limited ? t('own.areaLimited', { allowed: allowable, count: area.rules.length }) : undefined
      const custom = level === 'custom' ? t('customLevel', { allowed, count: area.rules.length }) : undefined
      return [custom, limit ?? t(`area.${area.id}.description`)].filter(Boolean).join(' · ')
    }
    const change = (next: AssistantRules) => onChange({ assistantRules: settledRules(area, next, saved, bounds) })
    const decide = (id: AssistantRuleId, on: boolean) => {
      const next = withAssistantRule(draft.assistantRules, id, on)
      let also = ''
      if (on && id !== first && !rules[first]) also = t('alsoOn', { name: t(`rule.${first}`) })
      if (!on && id === first && allowed > 1) also = t('allOff', { area: name, name: t(`rule.${first}`) })
      setAnnouncement(also)
      change(next)
    }

    return (
      <AreaRow<AssistantLevel>
        {...rowOf(area.id)}
        key={area.id}
        summary={summary()}
        marks={area.rules.map(({ id }) => (ruleAllows(rules, id) ? 'works' : 'off'))}
        level={level}
        options={levels.map(({ level: value, blocked }) => ({
          value,
          label: area.rules.length === 1 && value !== 'off' ? t('level.on') : t(`level.${value}`),
          disabled: blocked
        }))}
        onLevelChange={next => {
          setAnnouncement('')
          change(withAssistantLevel(area, draft.assistantRules, next))
        }}
        featureOff={featureOff}
        limited={limited}
        modified={area.rules.some(({ id }) => rules[id] !== effectiveSaved.assistantRules[id])}
      >
        {featureOff && area.feature ? (
          <Hint
            actions={
              administrator ? (
                <ResourceLink href={pagePath('/admin/system/features')}>{t('openFeatures')}</ResourceLink>
              ) : undefined
            }
          >
            {t('featureOffHint', { feature: featureNames(featurePresentations[area.feature].name) })}
          </Hint>
        ) : null}
        {/* The row above says it to everybody who sees it, and each switch to a screen reader. */}
        {allowable === 0 ? (
          <p
            id={`${reasonId}-${area.id}`}
            className='sr-only'
          >
            {lock.ofArea(area)}
          </p>
        ) : null}
        <ul
          aria-label={name}
          className='divide-y divide-surface-border/45'
        >
          {shown.map(rule => (
            <ActionSetting
              key={rule.id}
              rule={rule}
              allowed={rules[rule.id]}
              // The area says it once where nothing in it can be allowed.
              reason={allowable > 0 && lock.isLocked(rule.id) ? lock.ofRule(rule.id) : undefined}
              reasonId={allowable === 0 ? `${reasonId}-${area.id}` : undefined}
              modified={rules[rule.id] !== effectiveSaved.assistantRules[rule.id]}
              disabled={disabled || lock.isLocked(rule.id)}
              onChange={on => decide(rule.id, on)}
            />
          ))}
        </ul>
      </AreaRow>
    )
  }

  const areas = pageAreas.map(area => (isShellArea(area) ? shellArea() : ruleArea(area)))

  return (
    <div className='grid min-w-0 gap-3'>
      <span
        role='status'
        className='sr-only'
      >
        {announcement}
      </span>
      <div className='flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <h2 className='font-medium touch:text-lg/6'>{t('byArea')}</h2>
        {loading ? (
          <Skeleton className='h-5 w-44' />
        ) : (
          <p
            role='status'
            className='text-sm text-foreground-muted'
          >
            {t('allowed', {
              allowed: assistantRuleIds.filter(id => ruleAllows(rules, id)).length,
              count: assistantRuleIds.length
            })}
          </p>
        )}
      </div>
      <SearchField
        value={search.query}
        placeholder={t('search')}
        disabled={loading}
        onValueChange={search.setQuery}
      />
      <div
        role='group'
        aria-label={t('areaList')}
        aria-busy={loading || undefined}
        className={cn(panelSurfaceClassName, 'min-w-0 divide-y divide-surface-border/45 border-0')}
      >
        {areas.some(Boolean) ? (
          areas
        ) : (
          <StateView
            kind='no-results'
            scope='grid'
            icon={null}
            title={t('noResults')}
          />
        )}
      </div>
    </div>
  )
}
