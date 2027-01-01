'use client'

import { useTranslations } from 'next-intl'
import { countFieldChanges } from '@/components/ui/field-changes'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { AssistantAreas } from './assistant-areas'
import { CommandListField, type CommandListName } from './command-list-field'
import { PresetSection } from './preset-section'
import { ServerSection } from './server-section'
import type { AssistantDraft } from './assistant-areas-model'
import type { AssistantToken } from '@/shared/model/settings/assistant-token-check'

const commandLists: readonly CommandListName[] = ['androidCommands', 'containerCommands']

const toDraft = ({ assistantRules, shell }: AccessRules): AssistantDraft => ({ assistantRules, shell })

/** Each action counts as a change of its own. */
const countChanges = (draft: AssistantDraft, saved: AccessRules) =>
  countFieldChanges(draft.assistantRules, saved.assistantRules) + (draft.shell === saved.shell ? 0 : 1)

export const AssistantsPageClient = ({
  initialRules,
  tokens,
  loading = false
}: {
  initialRules: AccessRules
  /** The tokens of every account that assistants can use. */
  tokens: readonly AssistantToken[]
  loading?: boolean
}) => {
  const t = useTranslations('settingsAssistants')
  const form = useSavedDraft({
    saved: initialRules,
    toDraft,
    save: async draft => unwrapActionResult(await saveAccessRulesAction(draft)),
    countChanges,
    failed: t('saveFailed'),
    loading
  })
  const { draft, saved, change } = form

  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/admin/integrations/assistants'
        description={t('description')}
      />
      <PageContent>
        <SettingsSections>
          <ServerSection loading={loading} />
          <PresetSection
            draft={draft}
            disabled={form.disabled}
            loading={loading}
            onChange={change}
          />
          <AssistantAreas
            draft={draft}
            saved={saved}
            tokens={tokens}
            disabled={form.disabled}
            loading={loading}
            shellCommands={commandLists.flatMap(list => saved[list])}
            renderShellLists={() => (
              <div className='@container/settings-panel min-w-0 divide-y divide-surface-border/45'>
                {commandLists.map(list => (
                  <CommandListField
                    key={list}
                    list={list}
                    commands={saved[list]}
                    loading={loading}
                    className='px-0 max-sm:px-0'
                    // Only this list: what else was changed on the page waits for its own Save.
                    onSave={async commands => {
                      const lists: Partial<Pick<AccessRules, CommandListName>> = { [list]: commands }
                      form.rebase(unwrapActionResult(await saveAccessRulesAction(lists)))
                    }}
                  />
                ))}
              </div>
            )}
            onChange={change}
          />
          <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t('never')}</p>
        </SettingsSections>
        <UnsavedChanges {...form.bar} />
      </PageContent>
    </StandardPage>
  )
}

export const AssistantsPageSkeleton = () => (
  <AssistantsPageClient
    initialRules={defaultAccessRules}
    tokens={[]}
    loading
  />
)
