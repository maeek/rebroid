import { useState } from 'react'
import { IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/ui/hint'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { featurePresentations } from '@/shared/capabilities'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import {
  assistantLevelsOf,
  ruleAllows,
  withAssistantLevel,
  withAssistantRule,
  type AssistantArea,
  type AssistantLevel,
  type AssistantRuleId,
  type AssistantRules
} from '@/shared/model/settings/assistant-rules'
import { defaultRunLimits, limitAreasOf } from '@/shared/model/settings/run-rules'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ActionSetting } from '@/shared/ui/rule-areas/action-setting'
import { AreaRow } from '@/shared/ui/rule-areas/area-row'
import { useAreaSearch } from '@/shared/ui/rule-areas/use-area-search'
import { SearchField } from '@/shared/ui/search-field'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { StateView } from '@/shared/ui/state-view'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'

export type LimitedTrigger = 'schedule' | 'webhook'

const fieldOf = { schedule: 'scheduleRules', webhook: 'webhookRules' } as const

/** Only what was edited, because another administrator or page may have saved the rest since this one was opened. */
const editsOf = (draft: AssistantRules, saved: AssistantRules): Partial<AssistantRules> =>
  Object.fromEntries(Object.entries(draft).filter(([id, on]) => on !== saved[id as AssistantRuleId]))

const sameIn = (area: AssistantArea, one: AssistantRules, other: AssistantRules) =>
  area.rules.every(({ id }) => one[id] === other[id])

/** What the management steps of a workflow can do when a schedule or a webhook started it. */
export const RunLimits = ({
  trigger,
  rules,
  loading = false
}: {
  trigger: LimitedTrigger
  rules: AssistantRules
  loading?: boolean
}) => {
  const t = useTranslations('workflowLimits')
  const words = useTranslations('settingsAssistants')
  const featureNames = useTranslations('platformFeatures.names')
  const { manifest, isFeatureEnabled } = useFeatureFlags()
  const search = useAreaSearch()
  const [announcement, setAnnouncement] = useState('')
  const field = fieldOf[trigger]
  const defaults = defaultRunLimits[field]
  const form = useSavedDraft<AssistantRules, AssistantRules>({
    saved: rules,
    toDraft: saved => saved,
    save: async (draft, saved) =>
      unwrapActionResult(await saveAccessRulesAction({ [field]: editsOf(draft, saved) }))[field],
    failed: t('saveFailed'),
    loading
  })
  const { draft, saved } = form
  const areas = limitAreasOf(trigger)
  const canRestore = !loading && !areas.every(area => sameIn(area, draft, defaults))

  const areaRow = (area: AssistantArea) => {
    const shown = search.shownRules(area)
    if (shown.length === 0) return null
    const name = words(`area.${area.id}.name`)
    const first = area.rules[0].id
    const allowed = area.rules.filter(({ id }) => ruleAllows(draft, id)).length
    const levels = assistantLevelsOf(area)
    const level = levels.find(one => sameIn(area, withAssistantLevel(area, draft, one), draft)) ?? 'custom'
    const custom = level === 'custom' ? words('customLevel', { allowed, count: area.rules.length }) : undefined
    const featureOff = area.feature !== undefined && manifest !== null && !isFeatureEnabled(area.feature)

    const decide = (id: AssistantRuleId, on: boolean) => {
      let also = ''
      if (on && id !== first && !draft[first]) also = words('alsoOn', { name: words(`rule.${first}`) })
      if (!on && id === first && allowed > 1) also = words('allOff', { area: name, name: words(`rule.${first}`) })
      setAnnouncement(also)
      // Without its first rule nothing of an area works. Only the rules that are listed follow it.
      form.change(!on && id === first ? withAssistantLevel(area, draft, 'off') : withAssistantRule(draft, id, on))
    }

    return (
      <AreaRow<AssistantLevel>
        key={area.id}
        id={area.id}
        open={!loading && search.isOpen(area.id)}
        onToggle={() => search.toggle(area.id)}
        disabled={form.disabled}
        loading={loading}
        summary={[custom, words(`area.${area.id}.description`)].filter(Boolean).join(' · ')}
        marks={area.rules.map(({ id }) => (ruleAllows(draft, id) ? 'works' : 'off'))}
        level={level}
        options={levels.map(value => ({
          value,
          label: area.rules.length === 1 && value !== 'off' ? words('level.on') : words(`level.${value}`)
        }))}
        onLevelChange={next => {
          setAnnouncement('')
          form.change(withAssistantLevel(area, draft, next))
        }}
        featureOff={featureOff}
        modified={!sameIn(area, draft, saved)}
      >
        {featureOff && area.feature ? (
          <Hint
            actions={<ResourceLink href={pagePath('/admin/system/features')}>{words('openFeatures')}</ResourceLink>}
          >
            {words('featureOffHint', { feature: featureNames(featurePresentations[area.feature].name) })}
          </Hint>
        ) : null}
        <ul
          aria-label={name}
          className='divide-y divide-surface-border/45'
        >
          {shown.map(rule => (
            <ActionSetting
              key={rule.id}
              rule={rule}
              allowed={draft[rule.id]}
              modified={draft[rule.id] !== saved[rule.id]}
              disabled={form.disabled}
              onChange={on => decide(rule.id, on)}
            />
          ))}
        </ul>
      </AreaRow>
    )
  }

  const rows = areas.map(areaRow)

  return (
    <>
      <div className='@container/rule-areas grid min-w-0 gap-4'>
        <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t(`${trigger}.hint`)}</p>
        <div className='grid min-w-0 gap-3'>
          <span
            role='status'
            className='sr-only'
          >
            {announcement}
          </span>
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <div className='min-w-0 flex-1 basis-56'>
              <SearchField
                value={search.query}
                placeholder={words('search')}
                disabled={loading}
                onValueChange={search.setQuery}
              />
            </div>
            <Button
              variant='outline'
              disabled={!canRestore || form.disabled}
              onClick={() => {
                setAnnouncement('')
                form.change(Object.fromEntries(areas.flatMap(area => area.rules.map(({ id }) => [id, defaults[id]]))))
              }}
            >
              <IconRestore className='size-4' />
              {t('restoreDefaults')}
            </Button>
          </div>
          <div
            role='group'
            aria-label={words('areaList')}
            aria-busy={loading || undefined}
            className={cn(panelSurfaceClassName, 'min-w-0 divide-y divide-surface-border/45 border-0')}
          >
            {rows.some(Boolean) ? (
              rows
            ) : (
              <StateView
                kind='no-results'
                scope='grid'
                icon={null}
                title={words('noResults')}
              />
            )}
          </div>
        </div>
        {trigger === 'webhook' ? (
          <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t('webhook.never')}</p>
        ) : null}
      </div>
      <UnsavedChangesBar {...form.bar} />
      <UnsavedChangesGuard
        dirty={form.changeCount > 0}
        onDiscard={form.discard}
      />
    </>
  )
}
