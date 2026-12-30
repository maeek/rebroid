import { IconBrandAndroid, IconCast, IconDeviceMobileShare, IconVideo } from '@tabler/icons-react'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { hasPermission } from '@/shared/permissions/permissions'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/android'

export const android: CapabilityPresentation<typeof capability.android, 'android' | 'external'> = {
  features: {
    'feature.android': {
      name: 'android',
      Icon: IconBrandAndroid,
      order: 20,
      group: 'usage',
      docs: 'deployment#redroid-host-checks',
      deployment: ['display-sidecar'],
      destination: { label: 'android', href: pagePath('/admin/android/defaults') },
      backup: { holds: ['androidDevices'], leavesOut: ['deviceData'] }
    },
    'feature.display-virtual': {
      name: 'displayVirtual',
      Icon: IconCast,
      order: 60,
      group: 'devices',
      docs: 'user-guide#live-viewer',
      destination: { label: 'casting', href: pagePath('/admin/android/display'), whileOff: true }
    },
    'feature.display-webrtc': {
      name: 'displayWebrtc',
      Icon: IconVideo,
      order: 70,
      group: 'devices',
      docs: 'deployment#webrtc-media',
      destination: { label: 'casting', href: pagePath('/admin/android/display'), whileOff: true }
    },
    'feature.external-devices': {
      name: 'externalDevices',
      Icon: IconDeviceMobileShare,
      order: 80,
      group: 'devices',
      docs: 'deployment#external-android-devices',
      deployment: ['external-adb'],
      destination: { label: 'externalDevices', href: pagePath('/machines') },
      backup: { holds: ['externalDevices'], keys: ['externalDevices'] }
    }
  },
  setup: { android: { Icon: IconBrandAndroid, messages: 'options.android' } },
  machineKinds: {
    android: {
      feature: 'feature.android',
      order: 10,
      newHref: pagePath('/machines/new/android'),
      mayAdd: account => hasPermission(account.permissions, 'applications:create')
    },
    external: {
      feature: 'feature.external-devices',
      order: 30,
      // Opens the Connect existing device dialog over the inventory.
      newHref: withQuery(pagePath('/machines'), { connect: 'external' }),
      mayAdd: account => hasPermission(account.permissions, 'devices:enroll-external')
    }
  }
}
