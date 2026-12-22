import { IconBrowser, IconCast, IconDeviceMobile, IconDeviceMobileShare } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const androidArea = defineArea({
  group: 'android',
  Icon: IconDeviceMobile,
  feature: 'feature.android',
  access: forAdministrators,
  pages: {
    '/admin/android/defaults': { title: 'androidDefaults', nav: true, Icon: IconDeviceMobile },
    '/admin/android/display': { title: 'display', nav: true, Icon: IconCast, healthId: 'display' },
    '/admin/android/viewer': { title: 'viewer', nav: true, Icon: IconBrowser },
    '/admin/android/external-devices': {
      title: 'externalDevices',
      nav: true,
      Icon: IconDeviceMobileShare,
      feature: 'feature.external-devices'
    }
  }
})
