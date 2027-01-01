'use client'

import { useState } from 'react'
import { IconPlugConnected } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { connectPlatformNetworkContainerAction } from '@/server/orchestrator/platform/network-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { ConnectionFields } from './connection-fields'
import {
  candidateName,
  emptyConnection,
  isDefaultBridge,
  readConnection,
  type ConnectionDraft
} from './network-connect-model'
import { useConnectCandidates, type ConnectCandidate, type ConnectTarget } from './use-connect-candidates'

/** The two ends of the connection, once something is chosen. */
const endsOf = (target: ConnectTarget, chosen: ConnectCandidate | undefined) => {
  if (!chosen) return null
  if ('network' in target) return { network: target.network, container: chosen }
  if (!chosen.network) return null
  return { network: chosen.network, container: { id: target.container.id, name: candidateName(target.container) } }
}

/** What the form asks for: the other end. */
const wantedBy = (target: ConnectTarget) => ('network' in target ? 'container' : 'network')

/** The choice of the other end, or why there is none. */
const CandidateField = ({
  wants,
  candidates,
  value,
  hint,
  onValueChange
}: {
  wants: ReturnType<typeof wantedBy>
  candidates: ReturnType<typeof useConnectCandidates>
  value: string
  hint?: string
  onValueChange: (id: string) => void
}) => {
  const t = useTranslations('platformDetails.networkConnect')
  const failureText = useFailureText()
  if (candidates.error)
    return (
      <Notice
        tone='danger'
        title={t(`${wants}.failed`)}
        description={failureText.message(candidates.error)}
        retry={{ onRetry: () => void candidates.refetch(), pending: candidates.isFetching, variant: 'outline' }}
      />
    )
  if (candidates.data?.length === 0)
    return <p className='text-sm text-foreground-muted touch:text-base/6'>{t(`${wants}.empty`)}</p>
  return (
    <FormField
      layout='vertical'
      label={t(`${wants}.label`)}
      hint={hint}
      required
    >
      <SingleSelectCombobox
        value={value}
        disabled={candidates.isPending}
        placeholder={t(candidates.isPending ? `${wants}.loading` : `${wants}.choose`)}
        options={(candidates.data ?? []).map(({ id, name, description }) => ({ value: id, label: name, description }))}
        onValueChange={onValueChange}
      />
    </FormField>
  )
}

const ConnectForm = ({ target, onConnected }: { target: ConnectTarget; onConnected: () => void }) => {
  const t = useTranslations('platformDetails.networkConnect')
  const router = useRouter()
  const candidates = useConnectCandidates(target)
  const { run, pending, failure, clearFailure } = useAction()
  const [chosenId, setChosenId] = useState('')
  const [draft, setDraft] = useState<ConnectionDraft>(emptyConnection)
  const [checked, setChecked] = useState(false)
  const wants = wantedBy(target)
  const ends = endsOf(
    target,
    candidates.data?.find(({ id }) => id === chosenId)
  )
  const network = 'network' in target ? target.network : ends?.network
  const connection = network && { network, ...readConnection(draft, network) }
  const hasProblem = connection?.aliasesInvalid || connection?.addresses.some(({ problem }) => problem !== null)

  const connect = () => {
    if (!ends || !connection) return
    if (hasProblem) {
      setChecked(true)
      return
    }
    void run(async () => {
      unwrapActionResult(
        await connectPlatformNetworkContainerAction({
          hostId: target.hostId,
          id: ends.network.id,
          containerId: ends.container.id,
          ...connection.input
        })
      )
      toast({
        title: t('done', { container: ends.container.name, network: ends.network.name }),
        variant: 'success'
      })
      onConnected()
      router.refresh()
    })
  }

  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      submitDisabled={!ends}
      failure={failure}
      failureTitle={t('errorTitle')}
      onSubmit={connect}
    >
      <CandidateField
        wants={wants}
        candidates={candidates}
        value={chosenId}
        hint={network && isDefaultBridge(network) ? t('defaultBridge') : undefined}
        onValueChange={id => {
          setChosenId(id)
          clearFailure()
        }}
      />
      {connection && !isDefaultBridge(connection.network) ? (
        <ConnectionFields
          draft={draft}
          addresses={connection.addresses}
          aliasesInvalid={connection.aliasesInvalid}
          checked={checked}
          onChange={next => {
            setDraft(next)
            clearFailure()
          }}
          onChecked={() => setChecked(true)}
        />
      ) : null}
    </DialogForm>
  )
}

/** Opens the form that connects a container to a network, from the page of either. */
export const ConnectNetworkButton = ({ target }: { target: ConnectTarget }) => {
  const t = useTranslations('platformDetails.networkConnect')
  const [open, setOpen] = useState(false)
  const wants = wantedBy(target)
  return (
    <>
      <PageBarAction
        place='section'
        icon={IconPlugConnected}
        label={t('submit')}
        name={t(`${wants}.title`)}
        onClick={() => setOpen(true)}
      >
        <Button
          type='button'
          variant='secondary'
          onClick={() => setOpen(true)}
        >
          <IconPlugConnected className='size-4' />
          {t(`${wants}.title`)}
        </Button>
      </PageBarAction>
      <FormDialog
        open={open}
        size='md'
        title={t(`${wants}.title`)}
        description={t(`${wants}.description`)}
        onOpenChange={setOpen}
      >
        <ConnectForm
          target={target}
          onConnected={() => setOpen(false)}
        />
      </FormDialog>
    </>
  )
}
