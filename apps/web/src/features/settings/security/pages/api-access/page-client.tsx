'use client'

import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { defaultAccessRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'

type TokenRules = Pick<AccessRules, 'dockerContainers'>

const toDraft = ({ dockerContainers }: TokenRules): TokenRules => ({ dockerContainers })

export const ApiAccessPageClient = ({
  initialRules,
  loading = false
}: {
  initialRules: TokenRules
  loading?: boolean
}) => {
  const t = useTranslations('settingsSecurity.apiAccess')
  const form = useSavedDraft<TokenRules, TokenRules>({
    saved: initialRules,
    toDraft,
    save: async draft => unwrapActionResult(await saveAccessRulesAction(draft)),
    failed: t('saveFailed'),
    loading
  })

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
              <SettingsSection title={t('tokens.title')}>
                <SettingsItem
                  title={t('tokens.assistants')}
                  description={t.rich('tokens.assistantsHint', {
                    link: chunks => (
                      <ResourceLink href={pagePath('/admin/integrations/assistants')}>{chunks}</ResourceLink>
                    )
                  })}
                />
                <SettingsField
                  label={t('tokens.dockerContainers')}
                  field='dockerContainers'
                  description={t('tokens.dockerContainersHint')}
                >
                  {loading ? (
                    <Skeleton className='h-6 w-10 rounded-full' />
                  ) : (
                    <Switch
                      checked={form.draft.dockerContainers}
                      onCheckedChange={dockerContainers => form.change({ dockerContainers })}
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
    loading
  />
)
