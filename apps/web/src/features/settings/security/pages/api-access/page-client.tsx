'use client'

import { useTranslations } from 'next-intl'
import { countFieldChanges, FieldChangesProvider } from '@/components/ui/field-changes'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultAccessRules, shellRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { AssistantActionsFields } from './assistant-actions-fields'
import { CommandListField, type CommandListName } from './command-list-field'

/** Each action counts as a change of its own. */
const countChanges = (
  { assistantActions, ...draft }: AccessRules,
  { assistantActions: allowed, ...saved }: AccessRules
) => countFieldChanges(draft, saved) + countFieldChanges(assistantActions, allowed)

export const ApiAccessPageClient = ({
  initialRules,
  assistantsOn,
  loading = false
}: {
  initialRules: AccessRules
  /** Whether the MCP server answers. */
  assistantsOn: boolean
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.apiAccess')
  const form = useSavedDraft({
    saved: initialRules,
    toDraft: rules => rules,
    save: async draft => unwrapActionResult(await saveAccessRulesAction(draft)),
    countChanges,
    failed: t('saveFailed'),
    loading
  })
  const { draft: rules, change } = form
  const shellOptions = shellRules.map(value => ({ value, label: t(`shell.options.${value}`) }))

  const commandList = (list: CommandListName) => (
    <CommandListField
      list={list}
      commands={form.saved[list]}
      loading={loading}
      // Only this list: what else was changed on the page waits for its own Save.
      onSave={async commands => {
        const saved = unwrapActionResult(await saveAccessRulesAction({ ...form.saved, [list]: commands }))
        form.rebase(saved)
      }}
    />
  )

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/integrations/api-access'
          description={t('description')}
        />
        <PageContent>
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <SettingsSections>
              <SettingsSection
                title={t('assistants.title')}
                description={t('assistants.description')}
              >
                <SettingsItem
                  title={t('assistants.server')}
                  description={
                    assistantsOn
                      ? t.rich('assistants.on', {
                          link: chunks => <ResourceLink href={pagePath('/automations/mcp')}>{chunks}</ResourceLink>
                        })
                      : t.rich('assistants.off', {
                          link: chunks => (
                            <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
                          )
                        })
                  }
                />
                <SettingsBlock className='grid gap-4'>
                  <div className='grid gap-1'>
                    <p className='text-sm leading-5 font-medium touch:text-base/6'>{t('actions.title')}</p>
                    <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>
                      {t('actions.description')}
                    </p>
                  </div>
                  <AssistantActionsFields
                    allowed={rules.assistantActions}
                    loading={loading}
                    onChange={assistantActions => change({ assistantActions })}
                  />
                </SettingsBlock>
              </SettingsSection>

              <SettingsSection
                title={t('shell.title')}
                description={t('shell.description')}
              >
                <SettingsField
                  label={t('shell.allowed')}
                  field='shell'
                  description={t(`shell.hints.${rules.shell}`)}
                >
                  {loading ? (
                    <SegmentedControlPlaceholder options={shellOptions} />
                  ) : (
                    <SegmentedControl
                      aria-label={t('shell.allowed')}
                      value={rules.shell}
                      options={shellOptions}
                      onValueChange={shell => change({ shell })}
                    />
                  )}
                </SettingsField>
                {rules.shell === 'listed' ? (
                  <>
                    {commandList('androidCommands')}
                    {commandList('containerCommands')}
                  </>
                ) : null}
              </SettingsSection>

              <SettingsSection
                title={t('machines.title')}
                description={t('machines.description')}
              >
                <SettingsField
                  label={t('machines.dockerContainers')}
                  field='dockerContainers'
                  description={t('machines.dockerContainersHint')}
                >
                  {loading ? (
                    <Skeleton className='h-6 w-10 rounded-full' />
                  ) : (
                    <Switch
                      checked={rules.dockerContainers}
                      onCheckedChange={dockerContainers => change({ dockerContainers })}
                    />
                  )}
                </SettingsField>
              </SettingsSection>
            </SettingsSections>
          </fieldset>
          <UnsavedChanges {...form.bar} />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}

export const ApiAccessPageSkeleton = () => (
  <ApiAccessPageClient
    initialRules={defaultAccessRules}
    assistantsOn={false}
    loading
  />
)
