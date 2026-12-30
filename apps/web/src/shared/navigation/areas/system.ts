import {
  IconChartHistogram,
  IconCloudDownload,
  IconFolders,
  IconLogs,
  IconServer,
  IconServerSpark,
  IconToggleLeft
} from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const systemArea = defineArea({
  group: 'system',
  index: '/admin/system',
  Icon: IconServer,
  healthId: 'system',
  access: forAdministrators,
  pages: {
    '/admin/system': { title: 'system', nav: true, sections: true, Icon: IconServer },
    '/admin/system/health': { title: 'health', nav: true, Icon: IconServerSpark, healthId: 'system' },
    '/admin/system/health/orchestrator': { title: 'orchestrator' },
    '/admin/system/alerts': { title: 'alerts', nav: true, Icon: resourceIcons.alert },
    '/admin/system/alerts/rules': { title: 'alertRules' },
    '/admin/system/alerts/destinations': { title: 'alertDestinations' },
    '/admin/system/features': { title: 'features', nav: true, Icon: IconToggleLeft },
    '/admin/system/maintenance-tasks': { title: 'maintenanceTasks', nav: true, Icon: resourceIcons.maintenanceTask },
    '/admin/system/backups': { title: 'backups', nav: true, Icon: resourceIcons.backup },
    '/admin/system/updates': { title: 'updates', nav: true, Icon: IconCloudDownload },
    '/admin/system/storage': { title: 'storage', nav: true, Icon: IconFolders },
    '/admin/system/metrics': { title: 'metrics', nav: true, Icon: IconChartHistogram },
    '/admin/system/logs': { title: 'logs', nav: true, Icon: IconLogs }
  }
})
