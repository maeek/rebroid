import { IconPuzzle, IconTextRecognition } from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { defineArea, forAdministrators } from '../area'

export const integrationsArea = defineArea({
  group: 'integrations',
  Icon: IconPuzzle,
  access: forAdministrators,
  pages: {
    '/admin/integrations/ai-providers': {
      title: 'aiProviders',
      nav: true,
      Icon: GradientSparklesIcon,
      feature: 'feature.ai'
    },
    '/admin/integrations/ai-providers/[providerId]': { title: 'aiProvider', feature: 'feature.ai' },
    '/admin/integrations/ocr': {
      title: 'ocr',
      nav: true,
      Icon: IconTextRecognition,
      feature: 'feature.ocr',
      healthId: 'ocr'
    }
  }
})
