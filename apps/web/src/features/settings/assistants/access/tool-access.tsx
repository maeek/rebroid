import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { countFieldChanges } from '@/components/ui/field-changes'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { toast } from '@/hooks/use-toast'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { saveOwnAssistantLimitsAction } from '@/server/users/actions/own-assistant-limits-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { unlimitedOwnAssistants, type OwnAssistantLimits } from '@/shared/model/settings/own-assistant-limits'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { AssistantAreas } from './assistant-areas'
import { effectiveDraft, type AssistantDraft } from './assistant-areas-model'
import { CommandListField, type CommandListName } from './command-list-field'
import { StartingPoints } from './starting-points'
import type { AccessRules } from '@/shared/model/settings/access-rules'
import type { AssistantRules } from '@/shared/model/settings/assistant-rules'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

const commandLists: readonly CommandListName[] = ['androidCommands', 'containerCommands']

/** What the administrator allows. Only an administrator gets the lists of commands with it. */
export type AllowedRules = OwnAssistantLimits & Partial<Pick<AccessRules, CommandListName>>

export type ToolAccessData = {
  rules: AllowedRules
  /** The limits that the person set for their own assistants. */
  own: OwnAssistantLimits | null
  ownTokens: readonly AssistantToken[]
  /** The tokens of every account that assistants can use. Null for a person who does not decide for everyone. */
  tokens: readonly AssistantToken[] | null
}

/** Each rule is a field of its own, so that it counts as one change and follows what somebody else saves. */
type Fields = AssistantRules & Pick<AccessRules, 'shell'>

const toFields = ({ assistantRules, shell }: AssistantDraft): Fields => ({ ...assistantRules, shell })
const toDraft = ({ shell, ...assistantRules }: Fields): AssistantDraft => ({ assistantRules, shell })

/** Only what was edited, because another administrator or page may have saved the rest since this one was opened. */
const editsOf = (fields: Fields, saved: AssistantDraft) => {
  const before = toFields(saved)
  const edited = Object.entries(fields).filter(([key, value]) => value !== before[key as keyof Fields])
  const { shell, ...assistantRules } = Object.fromEntries(edited) as Partial<Fields>
  return { assistantRules, ...(shell && { shell }) }
}

/**
 * The changes of one's own limits that show. Those of what the administrator turned off do not, and count together as
 * one where nothing else changed, so that they can be saved.
 */
const countOwnChanges = (fields: Fields, saved: OwnAssistantLimits | null, bounds: AssistantDraft) => {
  const before = saved ?? unlimitedOwnAssistants
  const shown = countFieldChanges(
    toFields(effectiveDraft(toDraft(fields), bounds)),
    toFields(effectiveDraft(before, bounds))
  )
  return shown || Math.min(countFieldChanges(fields, toFields(before)), 1)
}

/** What assistants can do: those of everyone, which administrators decide, and a person's own, within that. */
export const ToolAccess = ({
  rules,
  own: ownLimits,
  ownTokens,
  tokens,
  loading = false
}: ToolAccessData & { loading?: boolean }) => {
  const t = useTranslations('settingsAssistants')
  const saveBar = useTranslations('sharedUi.unsavedChangesBar')
  const administrator = tokens !== null
  const [scope, setScope] = useState<'everyone' | 'own'>(administrator ? 'everyone' : 'own')
  // Both drafts stay while the other one is shown.
  const everyone = useSavedDraft<AllowedRules, Fields>({
    saved: rules,
    toDraft: toFields,
    save: async (fields, before) => unwrapActionResult(await saveAccessRulesAction(editsOf(fields, before))),
    failed: t('saveFailed'),
    loading
  })
  const bounds = everyone.saved
  const own = useSavedDraft<OwnAssistantLimits | null, Fields>({
    saved: ownLimits,
    toDraft: limits => toFields(limits ?? unlimitedOwnAssistants),
    save: async (fields, before) =>
      unwrapActionResult(await saveOwnAssistantLimitsAction(editsOf(fields, before ?? unlimitedOwnAssistants))),
    failed: t('own.saveFailed'),
    countChanges: (fields, saved) => countOwnChanges(fields, saved, bounds),
    loading
  })

  const forEveryone = scope === 'everyone'
  const form = forEveryone ? everyone : own
  const saved = forEveryone ? everyone.saved : (own.saved ?? unlimitedOwnAssistants)
  const draft = toDraft(form.draft)
  const shared = {
    draft,
    bounds: forEveryone ? undefined : bounds,
    disabled: form.disabled,
    loading,
    onChange: (next: Partial<AssistantDraft>) => form.change(toFields({ ...draft, ...next }))
  }

  return (
    <>
      <div className='@container/rule-areas grid min-w-0 gap-4'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2'>
          {administrator ? (
            <SegmentedControl
              aria-label={t('scope.label')}
              value={scope}
              disabled={loading}
              options={[
                {
                  value: 'everyone',
                  label: <DraftFieldLabel modified={everyone.changeCount > 0}>{t('scope.everyone')}</DraftFieldLabel>
                },
                {
                  value: 'own',
                  label: <DraftFieldLabel modified={own.changeCount > 0}>{t('scope.own')}</DraftFieldLabel>
                }
              ]}
              onValueChange={setScope}
            />
          ) : null}
          <p className='min-w-0 flex-1 basis-64 text-sm text-foreground-muted'>
            {t(forEveryone ? 'scope.everyoneHint' : 'scope.ownHint')}
          </p>
        </div>
        <StartingPoints {...shared} />
        <AssistantAreas
          {...shared}
          saved={saved}
          tokens={(forEveryone ? tokens : ownTokens) ?? []}
          administrator={administrator}
          shellCommands={forEveryone ? commandLists.flatMap(list => everyone.saved[list] ?? []) : []}
          shellLists={
            forEveryone ? (
              <div className='@container/settings-panel min-w-0 divide-y divide-surface-border/45'>
                {commandLists.map(list => (
                  <CommandListField
                    key={list}
                    list={list}
                    commands={everyone.saved[list] ?? []}
                    loading={loading}
                    className='px-0 max-sm:px-0'
                    // Only this list: what else was changed on the page waits for its own Save.
                    onSave={async commands => {
                      const lists: Partial<Pick<AccessRules, CommandListName>> = { [list]: commands }
                      everyone.rebase(unwrapActionResult(await saveAccessRulesAction(lists)))
                      toast({ title: saveBar('saved'), variant: 'success' })
                    }}
                  />
                ))}
              </div>
            ) : undefined
          }
        />
        <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t('never')}</p>
      </div>
      <UnsavedChangesBar
        key={scope}
        {...form.bar}
      />
      <UnsavedChangesGuard
        dirty={everyone.changeCount + own.changeCount > 0}
        onDiscard={() => {
          everyone.discard()
          own.discard()
        }}
      />
    </>
  )
}
