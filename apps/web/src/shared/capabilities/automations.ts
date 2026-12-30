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
      docs: 'user-guide#workflows',
      destination: { label: 'workflows', href: pagePath('/automations/workflows') },
      backup: { holds: ['workflows'], keys: ['workflowInputs', 'webhooks'] }
    },
    'feature.ai': {
      name: 'ai',
      Icon: GradientSparklesIcon,
      order: 40,
      group: 'automation',
      docs: 'operations#ai-providers',
      destination: { label: 'ai', href: pagePath('/admin/integrations/ai-providers') },
      backup: { holds: ['aiProviders'], keys: ['aiProviders'] }
    },
    'feature.ocr': {
      name: 'ocr',
      Icon: IconTextRecognition,
      order: 50,
      group: 'automation',
      docs: 'user-guide#text-in-a-picture',
      deployment: ['ocr-sidecar'],
      destination: { label: 'ocr', href: pagePath('/admin/integrations/ocr') }
    },
    'feature.mcp': {
      name: 'mcp',
      Icon: IconApi,
      order: 55,
      group: 'automation',
      docs: 'user-guide#ai-assistants',
      destination: { label: 'mcp', href: pagePath('/admin/integrations/api-access') }
    }
  }
}
