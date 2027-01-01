'use client'

import type { ReactNode } from 'react'
import { remoteDesktopProtocols } from '@rebroid/core/contracts/remote-desktop-values'
import { IconBrandAndroid, IconDeviceMobileShare } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { addableKinds, machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { remoteDesktopProtocolNames } from '@/shared/model/machines/remote-desktop'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import {
  ChoiceIcon,
  ConnectDeviceChoice,
  MachineChoice,
  MachineChoiceCard,
  MachineChoiceCards
} from '@/shared/ui/machine-choice-card'
import { MachineKindCards, type MachineKindCard } from '@/shared/ui/machine-kind-cards'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { protocolIcons } from '@/shared/ui/remote-desktop-form/protocol-icons'

/** The rows that come from another feature, which reads them. */
type FeatureRows = { virtualMachines: ReactNode; apps: ReactNode }

const AndroidCard = ({ kinds }: { kinds: readonly MachineKindId[] }) => {
  const t = useTranslations('machines.chooser')
  const own = kinds.includes('android')
  const external = kinds.includes('external')
  const description = () => {
    if (own && external) return t('androidCard.both')
    return t(own ? 'android.description' : 'external.description')
  }
  return (
    <MachineChoiceCard
      kind={own ? 'android' : 'external'}
      title={t('androidCard.title')}
      description={description()}
    >
      {own ? (
        <MachineChoice
          leading={<ChoiceIcon Icon={IconBrandAndroid} />}
          title={t('androidCard.new')}
          href={machineKinds.android.newHref}
        />
      ) : null}
      {external ? (
        <ConnectDeviceChoice
          leading={<ChoiceIcon Icon={IconDeviceMobileShare} />}
          title={t('androidCard.connect')}
        />
      ) : null}
    </MachineChoiceCard>
  )
}

const RemoteCard = () => {
  const t = useTranslations('machines.chooser.remoteCard')
  return (
    <MachineChoiceCard
      kind='remote-desktop'
      title={t('title')}
      description={t('description')}
    >
      {remoteDesktopProtocols.map(protocol => (
        <MachineChoice
          key={protocol}
          leading={<ChoiceIcon Icon={protocolIcons[protocol]} />}
          title={remoteDesktopProtocolNames[protocol]}
          href={pagePath(`/machines/new/${protocol}`)}
        />
      ))}
    </MachineChoiceCard>
  )
}

/** Where a single card would stand alone, its choices are the cards. */
const useSingleCards = (kinds: readonly MachineKindId[]): MachineKindCard[] => {
  const t = useTranslations('machines.chooser')
  const tProtocol = useTranslations('remoteDesktops.fields.protocolDetail')
  return kinds.flatMap((kind): MachineKindCard[] => {
    if (kind === 'remote-desktop')
      return remoteDesktopProtocols.map(protocol => ({
        kind: protocol,
        title: remoteDesktopProtocolNames[protocol],
        description: tProtocol(protocol),
        href: pagePath(`/machines/new/${protocol}`)
      }))
    const text = { kind, title: t(`${kind}.title`), description: t(`${kind}.description`) }
    // Connecting a phone opens the dialog over this page.
    return [kind === 'external' ? text : { ...text, href: machineKinds[kind].newHref }]
  })
}

/** The New chooser: a card for each area the account can add a machine in, whose rows each add one. */
export const AddDeviceChooser = ({
  kinds,
  virtualMachines,
  apps
}: { kinds: readonly MachineKindId[] } & Partial<FeatureRows>) => {
  const t = useTranslations('machines.chooser')
  const single = useSingleCards(kinds)
  const cards: ReactNode[] = []
  if (kinds.includes('android') || kinds.includes('external'))
    cards.push(
      <AndroidCard
        key='android'
        kinds={kinds}
      />
    )
  if (kinds.includes('virtual-machine'))
    cards.push(
      <MachineChoiceCard
        key='virtual-machine'
        kind='virtual-machine'
        title={t('virtual-machine.title')}
        description={t('virtual-machine.description')}
      >
        {virtualMachines}
      </MachineChoiceCard>
    )
  if (kinds.includes('container-workspace'))
    cards.push(
      <MachineChoiceCard
        key='container-workspace'
        kind='container-workspace'
        title={t('container-workspace.title')}
        description={t('container-workspace.description')}
      >
        {apps}
      </MachineChoiceCard>
    )
  if (kinds.includes('remote-desktop')) cards.push(<RemoteCard key='remote-desktop' />)
  return (
    <StandardPage>
      <PageHeader page='/machines/new' />
      <PageContent>
        {cards.length > 1 ? (
          <MachineChoiceCards count={cards.length}>{cards}</MachineChoiceCards>
        ) : (
          <MachineKindCards
            label={t('options')}
            cards={single}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

/** The same cards from what the browser knows of the account. The server checks them, and each page checks again. */
export const AddDeviceChooserLoading = (rows: FeatureRows) => {
  const user = useShellUser()
  const { isFeatureEnabled } = useFeatureFlags()
  const account = { permissions: user?.permissions ?? {}, isPlatformAdmin: user?.isPlatformAdmin ?? false }
  return (
    <AddDeviceChooser
      kinds={addableKinds(account, isFeatureEnabled)}
      {...rows}
    />
  )
}
