import { IconBook, IconSettings, IconShield } from '@tabler/icons-react'
import { defineArea } from '../area'

export const accountArea = defineArea({
  pages: {
    '/account/preferences': { title: 'preferences', nav: true, Icon: IconSettings },
    '/account/security': { title: 'accountSecurity', nav: true, Icon: IconShield },
    '/help/api': { title: 'apiReference', nav: true, Icon: IconBook },
    '/login': { title: 'signIn' },
    '/setup/password': { title: 'passwordChange' },
    '/setup/mfa': { title: 'mfaSetup' },
    '/setup/backup': { title: 'backupSetup' },
    '/setup/usage': { title: 'usageSetup' },
    '/setup/settings': { title: 'settingsSetup' }
  }
})
