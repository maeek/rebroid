import { IconHistory, IconShieldCheck, IconShieldLock } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const securityArea = defineArea({
  group: 'security',
  Icon: resourceIcons.group,
  access: forAdministrators,
  pages: {
    '/admin/security/users': { title: 'users', nav: true, Icon: resourceIcons.user },
    '/admin/security/users/[id]': { title: 'user' },
    '/admin/security/groups': { title: 'groups', nav: true, Icon: resourceIcons.group },
    '/admin/security/groups/[id]': { title: 'group' },
    '/admin/security/account-policy': { title: 'accountPolicy', nav: true, Icon: IconShieldLock },
    '/admin/security/audit-log': { title: 'auditLog', nav: true, Icon: IconHistory },
    '/admin/security/security-audit': { title: 'securityAudit', nav: true, Icon: IconShieldCheck }
  }
})
