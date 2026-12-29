import { IconApi, IconPuzzle, IconTextRecognition } from '@tabler/icons-react'
import { defineArea, forAdministrators } from '../area'
import { resourceIcons } from '../resource-icons'

export const integrationsArea = defineArea({
  group: 'integrations',
  index: '/admin/integrations',
  Icon: IconPuzzle,
  access: forAdministrators,
  pages: {
    '/admin/integrations': { title: 'integrations', nav: true, sections: true, Icon: IconPuzzle },
    '/admin/integrations/ai-providers': {
      title: 'aiProviders',
      nav: true,
      Icon: resourceIcons.aiProvider,
      feature: 'feature.ai'
    },
    '/admin/integrations/ai-providers/[providerId]': { title: 'aiProvider', feature: 'feature.ai' },
    '/admin/integrations/ocr': {
      title: 'ocr',
      nav: true,
      Icon: IconTextRecognition,
      feature: 'feature.ocr',
      healthId: 'ocr'
    },
    '/admin/integrations/api-access': { title: 'apiAccess', nav: true, Icon: IconApi }
  }
})
