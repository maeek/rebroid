import { IconBrowser, IconCast } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const androidArea = defineArea({
  group: 'android',
  Icon: resourceIcons.androidDevice,
  feature: 'feature.android',
  access: forAdministrators,
  pages: {
    '/admin/android/defaults': { title: 'androidDefaults', nav: true, Icon: resourceIcons.androidDevice },
    '/admin/android/display': { title: 'display', nav: true, Icon: IconCast, healthId: 'display' },
    '/admin/android/viewer': { title: 'viewer', nav: true, Icon: IconBrowser },
    '/admin/android/external-devices': {
      title: 'externalDevices',
      nav: true,
      Icon: resourceIcons.externalDevice,
      feature: 'feature.external-devices'
    }
  }
})
