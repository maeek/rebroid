import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Hint } from '@/components/ui/hint'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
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
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SearchField } from '@/shared/ui/search-field'
import { StateView } from '@/shared/ui/state-view'
import { ActionSetting } from './action-setting'
import { AreaRow } from './area-row'
import {
  effectiveDraft,
  isShellArea,
  levelsWithin,
  pageAreas,
  settledRules,
  shellMarks,
  type AssistantDraft,
  type PageAreaId
} from './assistant-areas-model'
import { useTokenCheck, type TokenCheck } from './use-token-check'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

const noToken = 'none'

const TokenSelect = ({
  tokens,
  own,
  check,
  disabled
}: {
  tokens: readonly AssistantToken[]
  /** All of them are the person's own, so that no name has to say whose they are. */
  own: boolean
  check: TokenCheck
  disabled: boolean
}) => {
  const t = useTranslations('settingsAssistants.check')
  const nameOf = ({ name, owner }: AssistantToken) => (own ? name : t('option', { token: name, owner: owner.name }))
  return (
    <Select
      value={check.token?.id ?? noToken}
      disabled={disabled || tokens.length === 0}
      onValueChange={id => check.selectToken(id === noToken ? undefined : id)}
    >
      <SelectTrigger
        aria-label={t('label')}
        className={cn('w-full min-w-0', !check.token && 'text-foreground-muted')}
      >
        <SelectValue>
          {(id: string) => {
            const token = tokens.find(one => one.id === id)
            if (token) return nameOf(token)
            return !disabled && tokens.length === 0 ? t('empty') : t('label')
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align='start'>
        <SelectItem value={noToken}>{t('none')}</SelectItem>
        {tokens.map(token => (
          <SelectItem
            key={token.id}
            value={token.id}
          >
            {nameOf(token)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** How much is allowed, or what the checked token can do of it. */
const CheckResult = ({ draft, own, check }: { draft: AssistantDraft; own: boolean; check: TokenCheck }) => {
  const t = useTranslations('settingsAssistants.check')
  const { token } = check
  const { allowed, works, ...missing } = check.summary(draft.assistantRules)
  if (!token) return t('allowed', { allowed, count: assistantRuleIds.length })
  const owner = token.owner.name
  if (!token.owner.usesTokens) return t('account', { owner })
  return (
    <span className='flex flex-wrap gap-x-1.5'>
      <span className='text-foreground'>{t('works', { works, allowed })}</span>
      {missing.token > 0 ? <span>{t('token', { count: missing.token })}</span> : null}
      {missing.owner > 0 ? <span>{t('owner', { self: String(own), count: missing.owner, owner })}</span> : null}
      {missing.feature > 0 ? <span>{t('feature', { count: missing.feature })}</span> : null}
      <span>
        {t.rich('expires', {
          time: () => (
            <DateTimeValue
              compact
              value={new Date(token.expiresAt).toISOString()}
            />
          )
        })}
      </span>
    </span>
  )
}

/** Every area with its level and, once open, its actions, and the check of a token against them. */
export const AssistantAreas = ({
  draft,
  saved,
  bounds,
  tokens,
  administrator,
  disabled,
  loading,
  shellCommands = [],
  shellLists,
  onChange
}: {
  draft: AssistantDraft
  saved: AssistantDraft
  /** What the administrator allows, where a person limits their own assistants. */
  bounds?: AssistantDraft
  tokens: readonly AssistantToken[]
  /** Whether the person may open the page of the features. */
  administrator: boolean
  disabled: boolean
  loading: boolean
  /** The listed commands, which the search finds too. */
  shellCommands?: readonly string[]
  shellLists?: ReactNode
  onChange: (draft: Partial<AssistantDraft>) => void
}) => {
  const t = useTranslations('settingsAssistants')
  const own = bounds !== undefined
  const check = useTokenCheck(tokens, own)
  const reasonId = useId()
  const [query, setQuery] = useState('')
  const [openAreas, setOpenAreas] = useState<ReadonlySet<PageAreaId>>(new Set())
  /** A search opens what it finds. Areas closed again stay closed until it changes. */
  const [closedInSearch, setClosedInSearch] = useState<ReadonlySet<PageAreaId>>(new Set())
  const [announcement, setAnnouncement] = useState('')
  const effective = effectiveDraft(draft, bounds)
  const effectiveSaved = effectiveDraft(saved, bounds)
  const { assistantRules: rules, shell } = effective
  const isLocked = (id: AssistantRuleId) => bounds !== undefined && !ruleAllows(bounds.assistantRules, id)

  const searched = query.trim().toLowerCase()
  const matches = (...texts: string[]) => texts.some(text => text.toLowerCase().includes(searched))
  const areaMatches = (id: PageAreaId) => matches(t(`area.${id}.name`), t(`area.${id}.description`))
  const shownRules = (area: AssistantArea) =>
    areaMatches(area.id) ? area.rules : area.rules.filter(({ id }) => matches(t(`rule.${id}`), id))

  const toggleArea = (id: PageAreaId) => {
    const change = searched ? setClosedInSearch : setOpenAreas
    change(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const rowOf = (id: PageAreaId) => ({
    id,
    open: !loading && (searched ? !closedInSearch.has(id) : openAreas.has(id)),
    onToggle: () => toggleArea(id),
    disabled,
    loading
  })

  const shellArea = () => {
    if (!areaMatches('shell') && !matches(...shellCommands)) return null
    const reason = shell === 'off' ? undefined : check.reason(check.shell)
    const most = bounds?.shell ?? 'any'
    const isWithin = (value: AccessRules['shell']) => shellRules.indexOf(value) <= shellRules.indexOf(most)
    const limit = most === 'any' ? undefined : t(`own.shell.most.${most}`)
    return (
      <AreaRow<AccessRules['shell']>
        {...rowOf('shell')}
        key='shell'
        summary={reason ?? limit ?? t('area.shell.description')}
        marks={shellMarks(shell, reason === undefined)}
        level={shell}
        options={shellRules.map(value => ({
          value,
          label: t(`shell.options.${value}`),
          disabled: !isWithin(value)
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
    const shown = shownRules(area)
    if (shown.length === 0) return null
    const name = t(`area.${area.id}.name`)
    const first = area.rules[0].id
    const { level, levels } = levelsWithin(area, draft, bounds)
    const allowable = area.rules.filter(({ id }) => !isLocked(id)).length
    const limited = allowable < area.rules.length
    const featureOff = area.feature !== undefined && check.isFeatureOff(area.feature)
    const { allowed, works } = check.summary(
      rules,
      area.rules.map(({ id }) => id)
    )

    const summary = () => {
      const limit = limited ? t('own.areaLimited', { allowed: allowable, count: area.rules.length }) : undefined
      if (allowable === 0) return t('own.areaOff')
      if (check.token && allowed > 0 && !featureOff) {
        const checked = works === allowed ? t('check.areaAll') : t('check.areaSome', { works, allowed })
        return [checked, limit].filter(Boolean).join(' · ')
      }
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

    /** The area says it already when its feature is off, or when the administrator allows none of it. */
    const reasonOf = (id: AssistantRuleId) => {
      if (isLocked(id)) return allowable > 0 ? t('own.locked') : undefined
      return rules[id] && !featureOff ? check.reasonOf(id) : undefined
    }

    return (
      <AreaRow<AssistantLevel>
        {...rowOf(area.id)}
        key={area.id}
        summary={summary()}
        marks={area.rules.map(({ id }) => check.markOf(rules, id))}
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
            {t('featureOffHint', { feature: check.featureName(area.feature) })}
          </Hint>
        ) : null}
        {allowable === 0 ? <Hint id={`${reasonId}-${area.id}`}>{t('own.allLocked')}</Hint> : null}
        <ul
          aria-label={name}
          className='divide-y divide-surface-border/45'
        >
          {shown.map(rule => (
            <ActionSetting
              key={rule.id}
              rule={rule}
              allowed={rules[rule.id]}
              reason={reasonOf(rule.id)}
              reasonId={allowable === 0 ? `${reasonId}-${area.id}` : undefined}
              modified={rules[rule.id] !== effectiveSaved.assistantRules[rule.id]}
              disabled={disabled || isLocked(rule.id)}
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
      <div className='grid min-w-0 gap-2 @min-[40rem]/assistants:grid-cols-2'>
        <SearchField
          value={query}
          placeholder={t('search')}
          disabled={loading}
          onValueChange={value => {
            setQuery(value)
            setClosedInSearch(new Set())
          }}
        />
        <TokenSelect
          tokens={tokens}
          own={own}
          check={check}
          disabled={loading}
        />
      </div>
      {loading ? (
        <Skeleton className='mx-1 h-5 w-52' />
      ) : (
        <div
          role='status'
          className='min-h-5 px-1 text-sm text-foreground-muted'
        >
          <CheckResult
            draft={effective}
            own={own}
            check={check}
          />
        </div>
      )}
      <div
        role='group'
        aria-label={t('list')}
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
