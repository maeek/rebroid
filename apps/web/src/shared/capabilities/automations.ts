import { IconApi, IconSchema, IconTextRecognition } from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { pagePath } from '@/shared/navigation/path'
import type { CapabilityPresentation } from './definition'
import type * as capability from '@rebroid/core/capabilities/automations'

export const automations: CapabilityPresentation<typeof capability.automations> = {
  features: {
    'feature.workflows': {
      name: 'workflows',
      Icon: IconSchema,
      order: 30,
      group: 'automation',
      destination: { label: 'workflows', href: pagePath('/automations/workflows') }
    },
    'feature.ai': {
      name: 'ai',
      Icon: GradientSparklesIcon,
      order: 40,
      group: 'automation',
      destination: { label: 'ai', href: pagePath('/admin/integrations/ai-providers') }
    },
    'feature.ocr': {
      name: 'ocr',
      Icon: IconTextRecognition,
      order: 50,
      group: 'automation',
      destination: { label: 'ocr', href: pagePath('/admin/integrations/ocr') }
    },
    'feature.mcp': {
      name: 'mcp',
      Icon: IconApi,
      order: 55,
      group: 'automation',
      destination: { label: 'mcp', href: pagePath('/admin/integrations/api-access') }
    }
  }
}
