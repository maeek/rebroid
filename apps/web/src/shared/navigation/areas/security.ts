import { IconHistory, IconShieldCheck, IconShieldLock, IconUser, IconUsers } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const securityArea = defineArea({
  group: 'security',
  Icon: IconUsers,
  access: forAdministrators,
  pages: {
    '/admin/security/users': { title: 'users', nav: true, Icon: IconUser },
    '/admin/security/users/[id]': { title: 'user' },
    '/admin/security/groups': { title: 'groups', nav: true, Icon: IconUsers },
    '/admin/security/groups/[id]': { title: 'group' },
    '/admin/security/account-policy': { title: 'accountPolicy', nav: true, Icon: IconShieldLock },
    '/admin/security/audit-log': { title: 'auditLog', nav: true, Icon: IconHistory },
    '/admin/security/security-audit': { title: 'securityAudit', nav: true, Icon: IconShieldCheck }
  }
})
