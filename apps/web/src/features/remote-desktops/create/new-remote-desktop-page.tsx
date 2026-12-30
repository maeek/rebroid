'use client'

import type { ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { loadingConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { newRemoteDesktopDraft } from '@/shared/ui/remote-desktop-form/remote-desktop-draft'
import { RemoteDesktopFields } from '@/shared/ui/remote-desktop-form/remote-desktop-fields'
import { useRemoteDesktopForm } from '@/shared/ui/remote-desktop-form/use-remote-desktop-form'
import { RelayMissingNotice } from '../relay-missing-notice'
import { OwnMachines } from './own-machines'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'
import type { Streamed } from '@/shared/model/streamed'

const Header = () => {
  const t = useTranslations('remoteDesktops.new')
  return (
    <PageHeader
      page='/machines/new/remote'
      description={t('description')}
    />
  )
}

const Panel = ({ pending, ...fields }: ComponentProps<typeof RemoteDesktopFields> & { pending: boolean }) => {
  const t = useTranslations('remoteDesktops.new')
  return (
    <Section
      surface='panel'
      title={t('title')}
      contentClassName='grid gap-6'
    >
      <RemoteDesktopFields
        {...fields}
        disabled={pending}
      />
      <div className='flex justify-end'>
        <MutationButton
          type='submit'
          pending={pending}
          pendingLabel={t('pending')}
        >
          {t('submit')}
        </MutationButton>
      </div>
    </Section>
  )
}

/** Adds a computer to connect to. Its page opens next, and only a click there connects. */
export const NewRemoteDesktopPage = ({
  available: availableSource,
  ownMachines: ownMachinesSource
}: {
  /** Whether the deployment has the stream relay. The form does not wait for it. */
  available: Streamed<boolean>
  /** The account's virtual machines, to which it may add a connection instead. */
  ownMachines: Streamed<ConnectableMachine[]>
}) => {
  const t = useTranslations('remoteDesktops.new')
  const router = useRouter()
  const { data: available } = useStreamed(availableSource)
  const { data: ownMachines } = useStreamed(ownMachinesSource)
  const form = useRemoteDesktopForm({
    save: createRemoteDesktopAction,
    failed: t('failed'),
    onSaved: ({ id, name }) => {
      toast({ title: t('added', { name }), variant: 'success' })
      router.push(remoteDesktopHref(id))
    }
  })
  return (
    <StandardPage>
      <Header />
      <PageContent>
        <DiffuseTransition
          state={available === false ? 'missing' : null}
          gap='1.5rem'
        >
          {available === false ? <RelayMissingNotice /> : null}
        </DiffuseTransition>
        <form
          noValidate
          onSubmit={event => void form.submit(event)}
        >
          <Panel
            draft={form.draft}
            onChange={form.change}
            invalid={form.invalid}
            access={form.access}
            accessInvalid={form.accessInvalid}
            pending={form.pending}
          />
        </form>
        {/* Under the form, so that nothing in it moves when they come. */}
        {ownMachines?.length ? <OwnMachines machines={ownMachines} /> : null}
      </PageContent>
    </StandardPage>
  )
}

export const NewRemoteDesktopLoading = () => (
  <StandardPage>
    <Header />
    <PageContent>
      <FormLoadingBoundary>
        <Panel
          draft={newRemoteDesktopDraft}
          onChange={() => undefined}
          invalid={[]}
          access={loadingConnectionAccess}
          pending={false}
          loading
        />
      </FormLoadingBoundary>
    </PageContent>
  </StandardPage>
)
