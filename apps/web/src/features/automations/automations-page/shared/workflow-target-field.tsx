'use client'

import type { ReactNode } from 'react'
import { useQuery, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import type { ShortcutDeviceOption, ShortcutOptions } from '@/shared/contracts/workflow-shortcut'

/** The combobox value for a device the workflow can run on. */
export const workflowTargetChoice = (item: Pick<ShortcutDeviceOption, 'kind' | 'id'>) => `${item.kind}:${item.id}`

/** Fresh device choices for running a workflow; never cached between dialogs. */
export const useWorkflowTargetOptions = (queryKey: QueryKey) =>
  useQuery({
    queryKey,
    queryFn: ({ signal }) => getBff<ShortcutOptions>('/api/bff/shortcuts/options?scope=all', signal),
    staleTime: 0,
    gcTime: 0,
    retry: false
  })

/**
 * The device field of a run dialog: the load failure with a retry, a loading line, `unavailable` when set, `empty`
 * when there are no devices, and otherwise the device combobox grouped by inventory.
 */
export function WorkflowTargetField({
  options,
  value,
  onValueChange,
  label,
  placeholder,
  unavailable,
  empty
}: {
  options: UseQueryResult<ShortcutOptions>
  value: string
  onValueChange: (value: string) => void
  label: string
  placeholder: string
  unavailable?: ReactNode
  empty: ReactNode
}) {
  const t = useTranslations('automationWorkflows')
  const failureText = useFailureText()
  const targets = options.data?.targets ?? []
  if (options.error)
    return (
      <Notice
        tone='warning'
        title={t('targetField.loadFailed')}
        description={failureText.message(options.error)}
        retry={{
          onRetry: () => void options.refetch(),
          label: t('targetField.retry'),
          variant: 'outline',
          placement: 'body'
        }}
      />
    )
  if (options.isPending) return <p role='status'>{t('targetField.loading')}</p>
  if (unavailable) return unavailable
  if (!targets.length) return empty
  return (
    <FormField
      layout='vertical'
      label={label}
      required
    >
      <SingleSelectCombobox
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        options={targets.map(item => ({
          value: workflowTargetChoice(item),
          Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
          label: item.name,
          description: item.description ?? item.id,
          group: item.kind === 'managed' ? t('inventory.managed') : t('inventory.external')
        }))}
      />
    </FormField>
  )
}
