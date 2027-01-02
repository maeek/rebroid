'use client'

import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { remoteDesktopHref, remoteDesktopProtocolNames } from '@/shared/model/machines/remote-desktop'
import { virtualMachineConnectionsHref } from '@/shared/model/machines/virtual-machine-links'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { loadingConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'
import { PageBarAction, PageWithBar } from '@/shared/ui/page/page-action-bar'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import {
  machineConnectionsQuery,
  saveMachineConnection
} from '@/shared/ui/remote-desktop-form/machine-connections-query'
import { newRemoteDesktopDraft, type MachineLink } from '@/shared/ui/remote-desktop-form/remote-desktop-draft'
import { RemoteDesktopFields } from '@/shared/ui/remote-desktop-form/remote-desktop-fields'
import { useRemoteDesktopForm } from '@/shared/ui/remote-desktop-form/use-remote-desktop-form'
import { RelayMissingNotice } from '../relay-missing-notice'
import { LinkedMachineField, LinkMachineButton } from './linked-machine-field'
import type { CreateRemoteDesktopInput } from '@/shared/contracts/remote-desktops'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'
import type { Streamed } from '@/shared/model/streamed'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

const Header = ({ protocol }: { protocol: RemoteDesktopProtocol }) => {
  const t = useTranslations('remoteDesktops.new')
  return (
    <PageHeader
      page={`/machines/new/${protocol}`}
      description={t('description', { protocol: remoteDesktopProtocolNames[protocol] })}
    />
  )
}

const Panel = ({
  form,
  pending,
  waiting = false,
  machine,
  ...fields
}: ComponentProps<typeof RemoteDesktopFields> & {
  /** The id of the form it stands in. Undefined while the page loads. */
  form?: string
  pending: boolean
  /** The form cannot be sent yet. */
  waiting?: boolean
  /** The field of the virtual machine, while the connection is linked to one. */
  machine?: ReactNode
}) => {
  const t = useTranslations('remoteDesktops.new')
  return (
    <Section
      surface='panel'
      title={t('title')}
      contentClassName='grid gap-6'
    >
      {machine}
      <RemoteDesktopFields
        {...fields}
        protocolChosen
        disabled={pending}
      />
      <PageBarAction
        place='heading'
        icon={IconPlus}
        label={t('submit')}
        accent
        form={form}
        disabled={waiting || !form}
        pending={pending}
      >
        <div className='flex justify-end'>
          <MutationButton
            type='submit'
            disabled={waiting}
            pending={pending}
            pendingLabel={t('pending')}
          >
            {t('submit')}
          </MutationButton>
        </div>
      </PageBarAction>
    </Section>
  )
}

/** The virtual machine that the new connection is linked to, once the person wants one, and what its host can reach. */
const useMachineLink = (machines: ConnectableMachine[]) => {
  /** Null without a link, and an empty text until a machine is chosen. */
  const [key, setKey] = useState<string | null>(null)
  const machine = machines.find(one => hostResourceKey(one) === key)
  const { data: reach, error } = useQuery({
    ...machineConnectionsQuery(machine?.hostId ?? '', machine?.uuid ?? ''),
    enabled: machine !== undefined
  })
  // Whoever may open this page may enter an address, and the list holds only machines whose connections they may change.
  const link: MachineLink | undefined =
    key === null ? undefined : { reach, hostKind: machine?.hostKind, mayType: true, connection: null }
  return { key, setKey, machine, link, error }
}

/**
 * Adds a computer to connect to. Its page opens next, and only a click there connects. One that is linked to a virtual
 * machine is a connection of that machine, and opens on its Console tab.
 */
export const NewRemoteDesktopPage = ({
  protocol,
  available: availableSource,
  ownMachines: ownMachinesSource
}: {
  protocol: RemoteDesktopProtocol
  /** Whether the deployment has the stream relay. The form does not wait for it. */
  available: Streamed<boolean>
  /** The account's virtual machines, to which it may link the connection. */
  ownMachines: Streamed<ConnectableMachine[]>
}) => {
  const t = useTranslations('remoteDesktops.new')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failure = useFailureText()
  const formId = useId()
  const { data: available } = useStreamed(availableSource)
  const { data: ownMachines = [] } = useStreamed(ownMachinesSource)
  const { key, setKey, machine, link, error } = useMachineLink(ownMachines)
  const form = useRemoteDesktopForm({
    initial: { ...newRemoteDesktopDraft, protocol },
    link,
    blocked: key !== null && !link?.reach,
    save: async (input: CreateRemoteDesktopInput) => {
      if (machine) {
        const { name } = await saveMachineConnection(queryClient, machine, input)
        return { name, href: virtualMachineConnectionsHref(machine.hostId, machine.uuid) }
      }
      const { id, name } = unwrapActionResult(await createRemoteDesktopAction(input))
      return { name, href: remoteDesktopHref(id) }
    },
    failed: t('failed'),
    onSaved: ({ name, href }) => {
      toast({ title: t('added', { name }), variant: 'success' })
      router.push(href)
    }
  })
  // An agent can connect also without the stream relay.
  const withoutRelay = available === false ? 'relay' : 'hosts'
  const missing = form.withoutHosts ? withoutRelay : null
  const machineError = () => {
    if (error) return failure.message(error)
    return form.submitted && !machine ? t('link.missing') : undefined
  }
  return (
    <PageWithBar page={`/machines/new/${protocol}`}>
      <StandardPage>
        <Header protocol={protocol} />
        <PageContent>
          <DiffuseTransition
            state={missing}
            gap='1.5rem'
          >
            {missing === 'relay' ? <RelayMissingNotice /> : null}
            {missing === 'hosts' ? (
              <Notice
                tone='warning'
                title={t('noHosts.title')}
                description={t('noHosts.description')}
              />
            ) : null}
          </DiffuseTransition>
          <form
            id={formId}
            noValidate
            onSubmit={event => void form.submit(event)}
          >
            <Panel
              form={formId}
              draft={form.draft}
              hosts={form.hosts}
              onChange={form.change}
              invalid={form.invalid}
              access={form.access}
              accessInvalid={form.accessInvalid}
              pending={form.pending}
              waiting={machine !== undefined && !link?.reach}
              link={link}
              addressAction={
                key === null && ownMachines.length > 0 ? (
                  <LinkMachineButton
                    disabled={form.pending}
                    onClick={() => setKey('')}
                  />
                ) : undefined
              }
              machine={
                key === null ? undefined : (
                  <LinkedMachineField
                    machines={ownMachines}
                    value={key}
                    error={machineError()}
                    disabled={form.pending}
                    onChange={setKey}
                    onUnlink={() => setKey(null)}
                  />
                )
              }
            />
          </form>
        </PageContent>
      </StandardPage>
    </PageWithBar>
  )
}

export const NewRemoteDesktopLoading = ({ protocol }: { protocol: RemoteDesktopProtocol }) => (
  <PageWithBar page={`/machines/new/${protocol}`}>
    <StandardPage>
      <Header protocol={protocol} />
      <PageContent>
        <FormLoadingBoundary blank>
          <Panel
            draft={{ ...newRemoteDesktopDraft, protocol }}
            onChange={() => undefined}
            invalid={[]}
            access={loadingConnectionAccess}
            pending={false}
          />
        </FormLoadingBoundary>
      </PageContent>
    </StandardPage>
  </PageWithBar>
)
