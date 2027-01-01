import { IconDevicesPc } from '@tabler/icons-react'
import { pagePath } from '@/shared/navigation/path'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/remote-desktops'

export const remoteDesktops: CapabilityPresentation<typeof capability.remoteDesktops, 'remote-desktop'> = {
  features: {
    'feature.remote-desktops': {
      name: 'remoteDesktops',
      Icon: IconDevicesPc,
      order: 97,
      group: 'usage',
      docs: 'deployment#remote-desktops',
      deployment: ['stream-relay'],
      destination: { label: 'remoteDesktops', href: pagePath('/admin/networking/remote-desktops') },
      backup: { holds: ['remoteDesktops'], keys: ['savedSignIns'] }
    }
  },
  setup: { 'remote-desktops': { Icon: IconDevicesPc, messages: 'options.remoteDesktops' } },
  machineKinds: {
    'remote-desktop': {
      feature: 'feature.remote-desktops',
      order: 27,
      // The chooser, where each protocol has a form of its own.
      newHref: pagePath('/machines/new'),
      mayAdd: account => remoteDesktopAbilities(account.permissions, account.isPlatformAdmin).create
    }
  }
}
