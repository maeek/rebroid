'use client'

import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { editsOf, toAccess, toFields, type AccessFields } from './access-draft'
import { accessOfPreset, presetOf } from './access-presets'
import { AssistantAreas } from './assistant-areas'
import { CommandListField, type CommandListName } from './command-list-field'
import { StartingPoints } from './starting-points'
import type { AssistantAccess } from '@/shared/model/settings/assistant-access'

const commandLists: readonly CommandListName[] = ['androidCommands', 'containerCommands']

type Limit = AssistantAccess & Pick<AccessRules, CommandListName>

/** The most that the assistant of anybody can do, which administrators decide. */
export const LimitForAll = ({ rules, loading = false }: { rules: Limit; loading?: boolean }) => {
  const t = useTranslations('settingsAssistants')
  const saveBar = useTranslations('sharedUi.unsavedChangesBar')
  const form = useSavedDraft<Limit, AccessFields>({
    saved: rules,
    toDraft: toFields,
    save: async (fields, before) => unwrapActionResult(await saveAccessRulesAction(editsOf(fields, before))),
    failed: t('saveFailed'),
    loading
  })
  const draft = toAccess(form.draft)
  const change = (next: Partial<AssistantAccess>) => form.change(toFields({ ...draft, ...next }))

  return (
    <div className='@container/rule-areas grid min-w-0 gap-6'>
      <div className='grid min-w-0 gap-3'>
        <p className='max-w-4xl text-sm text-foreground-muted'>{t('limit.hint')}</p>
        <StartingPoints
          label={t('limit.most')}
          value={presetOf(draft)}
          disabled={form.disabled}
          loading={loading}
          onChange={preset => change(accessOfPreset(preset))}
        />
      </div>
      <AssistantAreas
        draft={draft}
        saved={form.saved}
        administrator
        disabled={form.disabled}
        loading={loading}
        onChange={change}
        shellCommands={commandLists.flatMap(list => form.saved[list])}
        shellLists={
          <div className='@container/settings-panel min-w-0 divide-y divide-surface-border/45'>
            {commandLists.map(list => (
              <CommandListField
                key={list}
                list={list}
                commands={form.saved[list]}
                loading={loading}
                className='px-0 max-sm:px-0'
                // Only this list: what else was changed on the page waits for its own Save.
                onSave={async commands => {
                  const lists: Partial<Pick<AccessRules, CommandListName>> = { [list]: commands }
                  form.rebase(unwrapActionResult(await saveAccessRulesAction(lists)))
                  toast({ title: saveBar('saved'), variant: 'success' })
                }}
              />
            ))}
          </div>
        }
      />
      <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t('never')}</p>
      <UnsavedChanges {...form.bar} />
    </div>
  )
}

export const LimitForAllLoading = () => (
  <LimitForAll
    rules={defaultAccessRules}
    loading
  />
)
