import { IconHistory, IconShieldCheck, IconShieldLock } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const securityArea = defineArea({
  group: 'security',
  index: '/admin/security',
  Icon: resourceIcons.group,
  access: forAdministrators,
  pages: {
    '/admin/security': { title: 'security', nav: true, sections: true, Icon: resourceIcons.group },
    '/admin/security/users': { title: 'users', nav: true, Icon: resourceIcons.user },
    '/admin/security/users/[id]': { title: 'user' },
    '/admin/security/users/[id]/access': { title: 'userAccess' },
    '/admin/security/users/[id]/sessions': { title: 'userSessions' },
    '/admin/security/groups': { title: 'groups', nav: true, Icon: resourceIcons.group },
    '/admin/security/groups/new': { title: 'newGroup' },
    '/admin/security/groups/[id]': { title: 'group' },
    '/admin/security/groups/[id]/permissions': { title: 'groupPermissions' },
    '/admin/security/account-policy': { title: 'accountPolicy', nav: true, Icon: IconShieldLock },
    '/admin/security/audit-log': { title: 'auditLog', nav: true, Icon: IconHistory },
    '/admin/security/security-audit': { title: 'securityAudit', nav: true, Icon: IconShieldCheck }
  }
})
