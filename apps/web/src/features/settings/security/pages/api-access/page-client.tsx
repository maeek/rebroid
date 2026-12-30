'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  accessRulesSchema,
  commandLines,
  defaultAccessRules,
  shellRules,
  type AccessRules
} from '@/shared/model/settings/access-rules'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'

type CommandList = 'androidCommands' | 'containerCommands'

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
    save: async draft => {
      const saved = unwrapActionResult(await saveAccessRulesAction(draft))
      setTyped({})
      return saved
    },
    failed: t('saveFailed'),
    loading
  })
  const { draft: rules, change } = form
  // The text as typed: a list drops empty lines, which would take the line break from under the cursor.
  const [typed, setTyped] = useState<Partial<Record<CommandList, string>>>({})

  const shellOptions = shellRules.map(value => ({ value, label: t(`shell.options.${value}`) }))

  const commandList = (list: CommandList) => {
    const valid = accessRulesSchema.shape[list].safeParse(rules[list]).success
    return (
      <SettingsField
        label={t(`shell.${list}`)}
        field={list}
        description={t(`shell.${list}Hint`)}
        error={valid ? undefined : t('shell.invalid')}
        wide
      >
        {loading ? (
          <Skeleton className='h-40 w-full' />
        ) : (
          <Textarea
            rows={8}
            spellCheck={false}
            autoCapitalize='none'
            autoCorrect='off'
            className='w-full font-mono'
            value={typed[list] ?? rules[list].join('\n')}
            onChange={({ target }) => {
              setTyped(current => ({ ...current, [list]: target.value }))
              change({ [list]: commandLines(target.value) })
            }}
          />
        )}
      </SettingsField>
    )
  }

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
            </SettingsSections>
          </fieldset>
          <UnsavedChanges
            {...form.bar}
            onDiscard={() => {
              form.discard()
              setTyped({})
            }}
          />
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
