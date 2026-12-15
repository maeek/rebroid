'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError, type ActionResult } from '@/shared/actions/action-result'
import type { EgressGatewayCandidate, EgressGatewayCandidates } from '@/shared/contracts/egress-gateways'

/** Reads the running containers a gateway can use. */
export type EgressCandidatesApi = { candidates: () => Promise<ActionResult<EgressGatewayCandidates>> }

type Candidates =
  | { status: 'loading' }
  | { status: 'ready'; containers: EgressGatewayCandidate[] }
  | { status: 'failed'; message: string }

/** Lists the running containers a gateway can use while `open`, and again each time it opens. */
export const useEgressCandidates = (api: EgressCandidatesApi, open: boolean) => {
  const failureText = useFailureText()
  const [candidates, setCandidates] = useState<Candidates>({ status: 'loading' })
  useEffect(() => {
    if (!open) return
    let current = true
    void api.candidates().then(result => {
      if (!current) return
      setCandidates(
        result.ok
          ? { status: 'ready', containers: result.data.containers }
          : { status: 'failed', message: failureText.message(new ActionResultError(result.error)) }
      )
    })
    return () => {
      current = false
      setCandidates({ status: 'loading' })
    }
  }, [api, failureText, open])
  return candidates
}

const CandidateNotice = ({ candidates, emptyHint }: { candidates: Candidates; emptyHint: string }) => {
  const t = useTranslations('sharedUi.egressPicker')
  if (candidates.status === 'failed')
    return (
      <Notice
        tone='danger'
        title={t('listFailed')}
        description={candidates.message}
      />
    )
  if (candidates.status === 'ready' && candidates.containers.length === 0)
    return (
      <Notice
        tone='warning'
        title={t('empty')}
        description={emptyHint}
      />
    )
  return null
}

/**
 * A searchable list of running containers, by name, image or ID. `current` keeps the gateway's own container
 * choosable when editing, since the candidates leave out containers that already back a gateway.
 */
export const EgressContainerPicker = ({
  candidates,
  value,
  onValueChange,
  current,
  description,
  error,
  disabled = false,
  emptyHint
}: {
  candidates: Candidates
  value: string
  onValueChange: (containerName: string) => void
  current?: { name: string; id: string | null }
  description: string
  error?: string
  disabled?: boolean
  emptyHint: string
}) => {
  const t = useTranslations('sharedUi.egressPicker')
  const containers = candidates.status === 'ready' ? candidates.containers : []
  const options = [
    ...(current
      ? [
          {
            value: current.name,
            label: current.name,
            description: t('current'),
            keywords: current.id ? [current.id.slice(0, 12)] : []
          }
        ]
      : []),
    ...containers
      .filter(container => container.name !== current?.name)
      .map(container => ({
        value: container.name,
        label: container.name,
        description: `${container.image} · ${container.id.slice(0, 12)}`,
        keywords: [container.id]
      }))
  ]
  const placeholder = candidates.status === 'loading' ? t('loading') : t('search')
  return (
    <>
      <FormField
        layout='vertical'
        label={t('label')}
        required
        description={description}
        error={error}
      >
        <SingleSelectCombobox
          value={value}
          disabled={disabled || candidates.status !== 'ready' || options.length === 0}
          placeholder={placeholder}
          options={options}
          onValueChange={onValueChange}
        />
      </FormField>
      <CandidateNotice
        candidates={candidates}
        emptyHint={emptyHint}
      />
    </>
  )
}
