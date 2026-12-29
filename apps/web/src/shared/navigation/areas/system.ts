import {
  IconArchive,
  IconBellRinging,
  IconCalendarTime,
  IconLogs,
  IconServer,
  IconServerSpark,
  IconToggleLeft
} from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'

export const systemArea = defineArea({
  group: 'system',
  Icon: IconServer,
  healthId: 'system',
  access: forAdministrators,
  pages: {
    '/admin/system/health': { title: 'health', nav: true, Icon: IconServerSpark, healthId: 'system' },
    '/admin/system/health/orchestrator': { title: 'orchestrator' },
    '/admin/system/alerts': { title: 'alerts', nav: true, Icon: IconBellRinging },
    '/admin/system/alerts/rules': { title: 'alertRules' },
    '/admin/system/alerts/destinations': { title: 'alertDestinations' },
    '/admin/system/features': { title: 'features', nav: true, Icon: IconToggleLeft },
    '/admin/system/maintenance-tasks': { title: 'maintenanceTasks', nav: true, Icon: IconCalendarTime },
    '/admin/system/backups': { title: 'backups', nav: true, Icon: IconArchive },
    '/admin/system/logs': { title: 'logs', nav: true, Icon: IconLogs }
  }
})
