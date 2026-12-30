'use client'

import { useTranslations } from 'next-intl'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { addableKinds, machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { useShellUser } from '@/shared/model/shell-user-context'
import { MachineKindCards } from '@/shared/ui/machine-kind-cards'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

/** The New chooser: one card per machine kind the account can start now. */
export const AddDeviceChooser = ({ kinds }: { kinds: readonly MachineKindId[] }) => {
  const t = useTranslations('machines')
  return (
    <StandardPage>
      <PageHeader page='/machines/new' />
      <PageContent>
        <MachineKindCards
          label={t('chooser.options')}
          cards={kinds.map(kind => ({
            kind,
            title: t(`chooser.${kind}.title`),
            description: t(`chooser.${kind}.description`),
            // Connecting a phone opens the dialog over this page.
            ...(kind !== 'external' && { href: machineKinds[kind].newHref })
          }))}
        />
      </PageContent>
    </StandardPage>
  )
}

/** The same cards from what the browser knows of the account. The server checks them, and each page checks again. */
export const AddDeviceChooserLoading = () => {
  const user = useShellUser()
  const { isFeatureEnabled } = useFeatureFlags()
  const account = { permissions: user?.permissions ?? {}, isPlatformAdmin: user?.isPlatformAdmin ?? false }
  return <AddDeviceChooser kinds={addableKinds(account, isFeatureEnabled)} />
}
