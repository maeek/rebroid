'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { changeAssistantAction } from '@/server/users/actions/assistant-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { countShownChanges, editsOf, toAccess, toFields, type AccessFields } from '../access/access-draft'
import { accessOfPreset, presetOf } from '../access/access-presets'
import { AssistantAreas } from '../access/assistant-areas'
import { boundsOf, type Bounds } from '../access/assistant-areas-model'
import { StartingPoints } from '../access/starting-points'
import { AssistantFacts } from '../assistant-facts'
import { AssistantLogo } from '../assistant-logo'
import { DisconnectAssistant } from '../disconnect-assistant'
import { useAssistantTexts } from '../use-assistant-texts'
import { RenewAssistant } from './renew-assistant'
import type { AssistantSummary } from '@/shared/contracts/assistant'
import type { AssistantAccount } from '@/shared/model/settings/assistant-account'

const AccessForm = ({
  id,
  access,
  bounds,
  loading = false,
  onSaved
}: {
  id: string
  access: AssistantAccess
  bounds: Bounds
  loading?: boolean
  onSaved?: () => void
}) => {
  const t = useTranslations('settingsAssistants')
  const form = useSavedDraft<AssistantAccess, AccessFields>({
    saved: access,
    toDraft: toFields,
    save: async (fields, before) => {
      const { access: saved } = unwrapActionResult(await changeAssistantAction(id, editsOf(fields, before)))
      onSaved?.()
      return saved ?? fullAssistantAccess
    },
    failed: t('own.saveFailed'),
    countChanges: (fields, saved) => countShownChanges(fields, saved, bounds),
    loading
  })
  const draft = toAccess(form.draft)
  const change = (next: Partial<AssistantAccess>) => form.change(toFields({ ...draft, ...next }))
  return (
    <div className='@container/rule-areas grid min-w-0 gap-6'>
      <div className='grid min-w-0 gap-3'>
        <h2 className='font-medium touch:text-lg/6'>{t('connect.access')}</h2>
        <StartingPoints
          label={t('connect.access')}
          value={presetOf(draft)}
          bounds={bounds}
          disabled={form.disabled}
          loading={loading}
          onChange={preset => change(accessOfPreset(preset))}
        />
      </div>
      <AssistantAreas
        draft={draft}
        saved={form.saved}
        bounds={bounds}
        administrator={bounds.account.isPlatformAdmin}
        disabled={form.disabled}
        loading={loading}
        onChange={change}
      />
      <p className='max-w-4xl px-1 text-sm text-foreground-muted'>{t('never')}</p>
      <UnsavedChanges {...form.bar} />
    </div>
  )
}

/** One assistant: what it may do, its token, and the way to disconnect it. */
export const AssistantPage = ({
  assistant: read,
  limit,
  account,
  maxExpiryDays
}: {
  assistant: AssistantSummary
  /** The most that any assistant can do. */
  limit: AssistantAccess
  account: AssistantAccount
  maxExpiryDays: number
}) => {
  const t = useTranslations('settingsAssistants')
  const tool = useAssistantTexts().tool(read)
  const router = useRouter()
  const [disconnects, setDisconnects] = useState(false)
  const bounds = useMemo(() => boundsOf(limit, account), [limit, account])
  return (
    <StandardPage className='gap-2'>
      <CompactPageHeader
        page='/automations/mcp/[assistantId]'
        title={read.name}
        leading={<AssistantLogo tool={read.tool} />}
        nameMaxLength={100}
        onRename={async name => {
          unwrapActionResult(await changeAssistantAction(read.id, { name }))
          router.refresh()
        }}
        meta={
          <span className='flex min-w-0 flex-wrap gap-x-4 gap-y-1'>
            {/* The name often says it already. */}
            {read.name.includes(tool) ? null : <span>{tool}</span>}
            <AssistantFacts assistant={read} />
          </span>
        }
        actions={
          <div className='flex flex-wrap items-center gap-2'>
            <RenewAssistant
              assistant={read}
              maxExpiryDays={maxExpiryDays}
              onRenewed={() => router.refresh()}
            />
            <Button
              type='button'
              variant='danger-ghost'
              aria-haspopup='dialog'
              onClick={() => setDisconnects(true)}
            >
              {t('list.disconnect')}
            </Button>
          </div>
        }
      />
      <PageContent>
        <AccessForm
          id={read.id}
          access={read.access ?? fullAssistantAccess}
          bounds={bounds}
          onSaved={() => router.refresh()}
        />
      </PageContent>
      <DisconnectAssistant
        assistant={disconnects ? read : null}
        onDisconnected={() => router.replace(pagePath('/automations/mcp'))}
        onClose={() => setDisconnects(false)}
      />
    </StandardPage>
  )
}

const noBounds = boundsOf(fullAssistantAccess, { isPlatformAdmin: true, permissions: {} })

export const AssistantPageLoading = () => (
  <StandardPage className='gap-2'>
    <CompactPageHeader
      page='/automations/mcp/[assistantId]'
      title={<Skeleton className='h-8 w-48 max-w-full' />}
      resource={<Skeleton className='h-4 w-24' />}
      leading={<Skeleton className='size-8' />}
      meta={<Skeleton className='h-4 w-64 max-w-full' />}
      actions={<Skeleton className='h-9 w-56 max-w-full' />}
    />
    <PageContent>
      <AccessForm
        id=''
        access={fullAssistantAccess}
        bounds={noBounds}
        loading
      />
    </PageContent>
  </StandardPage>
)
