'use client'

import { useId, useState } from 'react'
import { alertKinds, alertRuleDefinitions } from '@rebroid/core/contracts/alert-values'
import { useTranslations } from 'next-intl'
import { countFieldChanges, FieldChangesProvider } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Label } from '@/components/ui/label'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { NumberInput } from '@/components/ui/number-input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { cn } from '@/lib/utils'
import { saveAlertRulesAction } from '@/server/orchestrator/alerts/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import type { AlertKind, AlertRule } from '@/shared/contracts/alerts'

/** What can be set of one kind. An empty box is null, as a number that the kind does not have. */
type RuleDraft = Omit<AlertRule, 'kind'>
type RuleDrafts = Record<AlertKind, RuleDraft>
type NumberName = 'limit' | 'minutes'

const defaultDraft = (kind: AlertKind): RuleDraft => ({
  enabled: true,
  limit: alertRuleDefinitions[kind].limit?.default ?? null,
  minutes: alertRuleDefinitions[kind].minutes?.default ?? null
})

const draftsFrom = (rules: readonly AlertRule[]) =>
  Object.fromEntries(
    alertKinds.map(kind => {
      const { enabled, limit, minutes } = rules.find(rule => rule.kind === kind) ?? defaultDraft(kind)
      return [kind, { enabled, limit, minutes }]
    })
  ) as RuleDrafts

const outOfBounds = (kind: AlertKind, name: NumberName, draft: RuleDraft) => {
  const bounds = alertRuleDefinitions[kind][name]
  const value = draft[name]
  return bounds !== undefined && (value === null || value < bounds.min || value > bounds.max)
}
const isInvalid = (kind: AlertKind, draft: RuleDraft) =>
  outOfBounds(kind, 'limit', draft) || outOfBounds(kind, 'minutes', draft)

const RuleNumber = ({
  kind,
  name,
  draft,
  onChange
}: {
  kind: AlertKind
  name: NumberName
  draft: RuleDraft
  onChange: (patch: Partial<RuleDraft>) => void
}) => {
  const t = useTranslations('alerts.rules')
  const bounds = alertRuleDefinitions[kind][name]
  if (!bounds) return null
  const limitUnit = kind === 'host.temperature' ? '°C' : '%'
  return (
    <FormField
      layout='vertical'
      className={cn('min-w-0', name === 'minutes' && '@min-[52rem]/settings-panel:col-start-2')}
      label={t(name)}
      field={[kind, name]}
      error={outOfBounds(kind, name, draft) ? t('outOfBounds', { min: bounds.min, max: bounds.max }) : undefined}
    >
      <NumberInput
        className='w-full'
        unit={name === 'limit' ? limitUnit : t('minutesUnit')}
        value={draft[name] ?? ''}
        min={bounds.min}
        max={bounds.max}
        onChange={event =>
          onChange({ [name]: event.target.value === '' ? null : Math.round(Number(event.target.value)) })
        }
      />
    </FormField>
  )
}

const RuleRow = ({
  kind,
  draft,
  loading,
  onChange
}: {
  kind: AlertKind
  draft: RuleDraft
  loading: boolean
  onChange: (patch: Partial<RuleDraft>) => void
}) => {
  const t = useTranslations('alerts.rules')
  const id = useId()
  const { limit, minutes } = alertRuleDefinitions[kind]
  return (
    <div className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-6 gap-y-3 px-6 py-4 [grid-template-areas:"text_numbers_switch"] max-sm:px-4 touch:py-5 @max-[52rem]/settings-panel:grid-cols-[minmax(0,1fr)_auto] @max-[52rem]/settings-panel:[grid-template-areas:"text_switch"_"numbers_numbers"]'>
      <div className='grid min-w-0 gap-1 [grid-area:text]'>
        <Label
          htmlFor={id}
          className='w-fit'
        >
          <DraftFieldLabel field={[kind, 'enabled']}>{t(`kinds.${kind}.label`)}</DraftFieldLabel>
        </Label>
        <p
          id={`${id}-description`}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {t(`kinds.${kind}.description`)}
        </p>
      </div>
      {draft.enabled && !loading && (limit || minutes) ? (
        // Two places, so that the numbers of all rules stand below each other.
        <div className='grid grid-cols-[repeat(2,minmax(0,9.5rem))] items-start gap-x-4 [grid-area:numbers]'>
          <RuleNumber
            kind={kind}
            name='limit'
            draft={draft}
            onChange={onChange}
          />
          <RuleNumber
            kind={kind}
            name='minutes'
            draft={draft}
            onChange={onChange}
          />
        </div>
      ) : null}
      <div className='flex [grid-area:switch]'>
        {loading ? (
          <Skeleton className='h-6 w-10 rounded-full' />
        ) : (
          <Switch
            id={id}
            aria-describedby={`${id}-description`}
            checked={draft.enabled}
            onCheckedChange={enabled =>
              // A number that was left empty would keep the page from being saved, out of sight.
              onChange(enabled || !isInvalid(kind, draft) ? { enabled } : { ...defaultDraft(kind), enabled })
            }
          />
        )}
      </div>
    </div>
  )
}

const groups = ['host', 'container'] as const

/** What Rebroid watches, and from when it is an alert. */
export const AlertRules = ({
  rules,
  loading = false,
  onSaved
}: {
  rules: AlertRule[]
  loading?: boolean
  onSaved: (rules: AlertRule[]) => void
}) => {
  const t = useTranslations('alerts.rules')
  const committed = draftsFrom(rules)
  const [edits, setEdits] = useState<Partial<RuleDrafts>>({})
  const drafts: RuleDrafts = { ...committed, ...edits }
  const { run, pending: saving } = useAction()
  const feedback = useSaveFeedback(JSON.stringify(drafts))
  const changes = countFieldChanges(drafts, committed)
  const invalid = alertKinds.some(kind => isInvalid(kind, drafts[kind]))

  const save = () =>
    run(
      async () => {
        const changed = alertKinds.filter(kind => JSON.stringify(drafts[kind]) !== JSON.stringify(committed[kind]))
        const saved = unwrapActionResult(await saveAlertRulesAction(changed.map(kind => ({ kind, ...drafts[kind] }))))
        onSaved(saved)
        setEdits({})
        feedback.confirmSaved(JSON.stringify(draftsFrom(saved)))
      },
      { failed: t('saveFailed') }
    )

  return (
    <FieldChangesProvider
      value={drafts}
      baseline={loading ? undefined : committed}
    >
      <fieldset
        disabled={loading || saving}
        aria-label={t('label')}
        className='min-w-0'
      >
        <SettingsSections>
          {groups.map(group => (
            <SettingsSection
              key={group}
              title={t(`groups.${group}.title`)}
              description={t(`groups.${group}.description`)}
            >
              {alertKinds
                .filter(kind => kind.startsWith(`${group}.`))
                .map(kind => (
                  <RuleRow
                    key={kind}
                    kind={kind}
                    draft={drafts[kind]}
                    loading={loading}
                    onChange={patch =>
                      setEdits(current => ({ ...current, [kind]: { ...(current[kind] ?? committed[kind]), ...patch } }))
                    }
                  />
                ))}
            </SettingsSection>
          ))}
        </SettingsSections>
      </fieldset>
      <UnsavedChanges
        changeCount={loading ? 0 : changes}
        saving={saving}
        saved={feedback.saved}
        saveDisabled={invalid}
        onSave={() => void save()}
        onDiscard={() => setEdits({})}
      />
    </FieldChangesProvider>
  )
}
