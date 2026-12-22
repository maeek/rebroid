import { useTranslations } from 'next-intl'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { MachineKindCards } from '@/shared/ui/machine-kind-cards'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

const defaultKinds: readonly MachineKindId[] = ['android', 'external']

/** The New chooser: one card per machine kind the account can start now. */
export const AddDeviceChooser = ({
  loading = false,
  kinds = defaultKinds
}: {
  loading?: boolean
  kinds?: readonly MachineKindId[]
}) => {
  const t = useTranslations('machines')
  return (
    <StandardPage>
      <PageHeader page='/machines/new' />
      <PageContent>
        <MachineKindCards
          label={t('chooser.options')}
          loading={loading}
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
export const AddDeviceChooserLoading = () => <AddDeviceChooser loading />
