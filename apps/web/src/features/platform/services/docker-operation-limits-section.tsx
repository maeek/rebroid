'use client'

import { useState } from 'react'
import { dockerOperationLimitsSchema, type DockerOperationLimits } from '@rebroid/core/contracts/settings-forms'
import { IconPencil } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { SettingsActionButton } from '@/shared/ui/actions/settings-action-button'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { dockerOperationLimitFields, formatOperationLimitDuration } from './docker-operation-limit-fields'
import { DockerOperationLimitsDialog, type OperationLimitsDraft } from './docker-operation-limits-dialog'

const endpoint = '/api/bff/platform/docker-operation-limits'
const loadLimits = () => getBff<DockerOperationLimits>(endpoint)

export const DockerOperationLimitsSection = ({
  onSaved,
  loading = false
}: {
  onSaved: () => void
  loading?: boolean
}) => {
  const t = useTranslations('platformServices.limits')
  const { data, error, isLoading, isValidating, mutate, replaceData } = usePollingQuery(
    'docker:operation-limits',
    loadLimits,
    {
      intervalMs: null,
      enabled: !loading
    }
  )
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<OperationLimitsDraft | null>(null)
  const { run, pending, failure, clearFailure } = useAction()
  const parsed = dockerOperationLimitsSchema.safeParse(
    Object.fromEntries(dockerOperationLimitFields.map(({ key }) => [key, Number(draft?.[key])]))
  )
  const changed = data && draft && dockerOperationLimitFields.some(({ key }) => Number(draft[key]) !== data[key])
  const setDialogOpen = (next: boolean) => {
    if (pending) return
    if (next) {
      if (!data || loading || isLoading) return
      setDraft({
        maxConcurrentReads: String(data.maxConcurrentReads),
        maxConcurrentLongOperations: String(data.maxConcurrentLongOperations),
        slowRequestWarningMs: String(data.slowRequestWarningMs),
        longOperationTimeoutMs: String(data.longOperationTimeoutMs)
      })
      clearFailure()
    }
    setOpen(next)
  }
  const save = async () => {
    if (!open || !parsed.success || !changed) return
    await run(
      async () => {
        const saved = await sendBff<DockerOperationLimits>(endpoint, parsed.data, 'PATCH')
        await replaceData(saved)
        setOpen(false)
        toast({ title: t('saved'), variant: 'success' })
        onSaved()
      },
      { fallback: t('saveFallback') }
    )
  }
  return (
    <FieldChangesProvider
      value={Object.fromEntries(dockerOperationLimitFields.map(({ key }) => [key, Number(draft?.[key])]))}
      baseline={data}
    >
      <Dialog
        open={open}
        onOpenChange={setDialogOpen}
      >
        <ServiceSummarySection
          title={t('title')}
          description={t('description')}
          headerActions={
            <DialogTrigger asChild>
              <SettingsActionButton
                label={t('edit')}
                desktopIcon={IconPencil}
                disabled={!data || loading || isLoading}
              />
            </DialogTrigger>
          }
          loading={loading || isLoading}
          facts={
            !loading && error && !data
              ? []
              : dockerOperationLimitFields.map(field => {
                  let value: string | null = null
                  if (data) {
                    const quantity = data[field.key]
                    if (field.kind === 'duration') value = formatOperationLimitDuration(quantity, t)
                    else value = t(`fields.${field.key}.count`, { count: quantity })
                  }
                  return { label: t(`fields.${field.key}.label`), value }
                })
          }
        >
          {!loading && error && !data ? (
            <SettingsBlock>
              <Notice
                tone='danger'
                title={t('unavailableTitle')}
                description={t('unavailableDescription')}
                retry={{ pending: isValidating, onRetry: () => void mutate() }}
              />
            </SettingsBlock>
          ) : null}
        </ServiceSummarySection>
        {draft ? (
          <DockerOperationLimitsDialog
            draft={draft}
            pending={pending}
            canSave={Boolean(changed && parsed.success)}
            error={failure?.message ?? null}
            onChange={(key, value) => setDraft(current => (current ? { ...current, [key]: value } : current))}
            onSave={() => void save()}
            onCancel={() => setDialogOpen(false)}
          />
        ) : null}
      </Dialog>
    </FieldChangesProvider>
  )
}
