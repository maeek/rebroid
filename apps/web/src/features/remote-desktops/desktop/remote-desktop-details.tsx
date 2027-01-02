'use client'

import { localHostId } from '@rebroid/core/contracts/host-values'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { remoteDesktopAddress } from '@/shared/model/machines/remote-desktop'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { HostName } from '@/shared/ui/host-name'
import { readableFingerprint } from '@/shared/ui/remote-screen/fingerprint'
import { useProtocolName } from '../use-protocol-name'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** What Rebroid keeps about a remote desktop. */
export const RemoteDesktopDetails = ({
  desktop,
  owner
}: {
  desktop: RemoteDesktop
  /** Whose it is, for administrators. The name is undefined until it is read. */
  owner?: { name?: string | null }
}) => {
  const t = useTranslations('remoteDesktops')
  const formatters = useFormatters()
  const protocolName = useProtocolName()
  const { protocol, identity, lastOpenedAt, createdAt, connectsFrom } = desktop
  const address = remoteDesktopAddress(desktop)
  const fingerprint = identity.pinned ? readableFingerprint(identity.pinned) : null

  const fields: DetailField[] = [
    { label: t('page.details.protocol'), value: protocolName(protocol) },
    { label: t('page.details.address'), value: address, copyValue: address, code: true },
    ...(connectsFrom.hostId === localHostId
      ? []
      : [
          {
            label: t('connectsFrom.detail'),
            value: (
              <HostName
                linked
                hostId={connectsFrom.hostId}
                name={connectsFrom.name ?? t('connectsFrom.removedAgent')}
              />
            )
          }
        ]),
    {
      label: t('page.details.lastOpened'),
      value: lastOpenedAt ? formatters.dateTime(lastOpenedAt) : t('neverOpened')
    },
    ...(owner
      ? [
          {
            label: t('page.details.owner'),
            value:
              owner.name === undefined ? (
                <Skeleton className='h-4 w-24' />
              ) : (
                (owner.name ?? t('page.details.ownerUnknown'))
              )
          }
        ]
      : []),
    { label: t('page.details.added'), value: formatters.dateTime(createdAt) },
    // VNC names no server.
    ...(protocol === 'rdp' || protocol === 'ssh'
      ? [
          {
            label: t(`page.details.${protocol === 'rdp' ? 'certificate' : 'hostKey'}`),
            value: fingerprint ?? t('page.details.notRemembered'),
            ...(fingerprint && { copyValue: fingerprint, code: true }),
            fullWidth: true
          }
        ]
      : [])
  ]
  return (
    <Section
      surface='panel'
      title={t('page.details.title')}
    >
      <DetailFields fields={fields} />
    </Section>
  )
}
