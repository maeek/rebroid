'use client'

import { useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { mcpPath } from '@/shared/contracts/api-token'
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

type CommandList = 'androidCommands' | 'containerCommands'

const useOrigin = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => ''
  )

const changesBetween = (rules: AccessRules, committed: AccessRules) =>
  (Object.keys(rules) as (keyof AccessRules)[]).filter(
    key => JSON.stringify(rules[key]) !== JSON.stringify(committed[key])
  ).length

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
  const origin = useOrigin()
  const [rules, setRules] = useState(initialRules)
  const [committed, setCommitted] = useState(initialRules)
  // The text as typed: a list drops empty lines, which would take the line break from under the cursor.
  const [typed, setTyped] = useState<Partial<Record<CommandList, string>>>({})
  const { run, pending } = useAction()
  const saveFeedback = useSaveFeedback(JSON.stringify(rules))
  const changeCount = loading ? 0 : changesBetween(rules, committed)
  const change = (patch: Partial<AccessRules>) => setRules(current => ({ ...current, ...patch }))

  const save = async () => {
    saveFeedback.resetSaveFeedback()
    await run(
      async () => {
        const saved = unwrapActionResult(await saveAccessRulesAction(rules))
        setRules(saved)
        setCommitted(saved)
        setTyped({})
        saveFeedback.confirmSaved(JSON.stringify(saved))
      },
      { failed: t('saveFailed') }
    )
  }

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
    <FieldChangesProvider
      value={rules}
      baseline={loading ? undefined : committed}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/integrations/api-access'
          description={t('description')}
        />
        <PageContent>
          <fieldset
            disabled={loading || pending}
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
                          link: chunks => <ResourceLink href={pagePath('/account/security')}>{chunks}</ResourceLink>
                        })
                      : t.rich('assistants.off', {
                          link: chunks => (
                            <ResourceLink href={pagePath('/admin/system/features')}>{chunks}</ResourceLink>
                          )
                        })
                  }
                >
                  {assistantsOn && origin ? (
                    <span className='flex min-w-0 items-center gap-2'>
                      <code className='min-w-0 text-sm [overflow-wrap:anywhere]'>{origin + mcpPath}</code>
                      <CopyButton
                        value={origin + mcpPath}
                        label={t('assistants.copy')}
                      />
                    </span>
                  ) : null}
                </SettingsItem>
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
            changeCount={changeCount}
            saving={pending}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={() => {
              setRules(committed)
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
