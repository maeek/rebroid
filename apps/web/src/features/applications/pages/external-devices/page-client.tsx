'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { ExternalDeviceRegistrationDialog } from '../register-device/registration-dialog'
import { AvailabilityNotice } from './availability-notice'
import { DeviceGallery } from './device-gallery'
import styles from './device-gallery.module.css'
import type { ExternalDevice, ExternalDeviceAvailability } from '@/shared/contracts/external-device'

export function ExternalDevicesPage({
  initialDevices,
  availability,
  administrator,
  canEnroll,
  canConnect,
  canPreview = false,
  userId,
  openRegistration = false,
  loading = false
}: {
  initialDevices: ExternalDevice[]
  availability?: ExternalDeviceAvailability
  administrator: boolean
  canEnroll: boolean
  canConnect: boolean
  canPreview?: boolean
  userId: string
  openRegistration?: boolean
  loading?: boolean
}) {
  const router = useRouter()
  const [devices, setDevices] = useState(initialDevices)
  const [registrationOpen, setRegistrationOpen] = useState(openRegistration)
  const enabled = availability?.enabled === true
  const status = availability?.status
  const showGallery = loading || devices.length > 0
  const canRegister = !loading && canEnroll && enabled
  const showRegistration = () => setRegistrationOpen(true)
  const closeRegistration = () => {
    setRegistrationOpen(false)
    if (openRegistration) router.replace('/devices')
  }
  const openRegisteredDevice = (device: ExternalDevice) => {
    setDevices(current => [device, ...current.filter(row => row.id !== device.id)])
    setRegistrationOpen(false)
    const href = externalDeviceHref(device.id, 'connection')
    if (openRegistration) router.replace(href)
    else router.push(href)
  }
  const canEnrollUsb = administrator && availability?.usb === 'configured'
  const description = canEnrollUsb
    ? 'Pair an Android phone over Wi-Fi, connect over USB, or enter an ADB address.'
    : 'Pair an Android phone over Wi-Fi or register an existing ADB connection.'
  let emptyDescription = 'Ask an administrator for the Enroll external devices privilege to add your own devices.'
  if (canEnroll) {
    emptyDescription = canConnect
      ? 'Register a device, then verify its ADB connection to open the viewer.'
      : 'You can register a device. Ask an administrator for Use external devices permission to connect it.'
  }
  let headerAction
  if (loading) headerAction = <Skeleton className='h-(--page-header-control-size) w-36' />
  else if (canRegister)
    headerAction = (
      <Button onClick={showRegistration}>
        <IconPlus
          aria-hidden
          className='size-4'
        />{' '}
        Register device
      </Button>
    )
  return (
    <StandardPage className={showGallery ? styles.page : undefined}>
      <PageHeader
        title='Devices'
        section={{ label: 'Devices' }}
        breadcrumbLabel='All devices'
        description={description}
        actions={headerAction}
      />
      <PageContent className={showGallery ? styles.content : undefined}>
        {!loading && status && status !== 'available' ? (
          <AvailabilityNotice
            status={status}
            administrator={administrator}
          />
        ) : null}
        {!showGallery && enabled ? (
          <StateView
            kind='empty'
            headingLevel={2}
            scope='grid'
            artwork='external-devices'
            artworkSize='page'
            title='No external devices yet'
            description={emptyDescription}
            actions={
              canRegister ? [{ label: 'Register device', onClick: showRegistration, variant: 'primary' }] : undefined
            }
          />
        ) : null}
        {showGallery ? (
          <DeviceGallery
            loading={loading}
            devices={devices}
            canPreview={device => enabled && canConnect && canPreview && device.ownerUserId === userId}
          />
        ) : null}
      </PageContent>
      {canRegister ? (
        <ExternalDeviceRegistrationDialog
          open={registrationOpen}
          canEnrollUsb={canEnrollUsb}
          canConnect={canConnect}
          canManageBroker={administrator}
          onClose={closeRegistration}
          onRegistered={openRegisteredDevice}
        />
      ) : null}
    </StandardPage>
  )
}

export const ExternalDevicesLoading = () => (
  <ExternalDevicesPage
    initialDevices={[]}
    administrator={false}
    canEnroll={false}
    canConnect={false}
    userId=''
    loading
  />
)
