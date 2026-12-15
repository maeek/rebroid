import type { ComponentType } from 'react'
import { IconFolder, IconSchema } from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { resolveRuntimeFileAccess } from '@/shared/permissions/runtime-files'
import { canRunAiAgent } from '@/shared/permissions/workflows'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

export type RuntimeToolId = 'files' | 'ai-agent' | 'workflows'
interface RuntimeToolDefinition {
  id: RuntimeToolId
  title: string
  description: string
  Icon: ComponentType<{ className?: string }>
}
export const runtimeInlineSectionClassName = 'rounded-none border-0 bg-transparent p-0 shadow-none backdrop-blur-none'
export const runtimeToolPanelClassName = (toolId: RuntimeToolId | null) =>
  toolId === 'ai-agent' ? 'flex min-h-40 flex-1 flex-col overflow-hidden lg:h-full' : 'overflow-auto transform-gpu'

export const getRuntimeTools = ({
  permissions,
  isFeatureEnabled,
  aiAgentAvailable
}: {
  permissions: PermissionMap
  isFeatureEnabled: (key: FeatureFlagKey) => boolean
  /** Whether an enabled AI provider offers an enabled model; without one the AI agent has nothing to run. */
  aiAgentAvailable: boolean
}): RuntimeToolDefinition[] => {
  const tools: RuntimeToolDefinition[] = []
  if (aiAgentAvailable && canRunAiAgent(permissions, isFeatureEnabled)) {
    tools.push({ id: 'ai-agent', title: 'AI agent', description: 'Run AI-assisted tasks', Icon: GradientSparklesIcon })
  }
  if (isFeatureEnabled('feature.workflows') && hasPermission(permissions, 'automations:run')) {
    tools.push({ id: 'workflows', title: 'Workflows', description: 'Run workflows for this app', Icon: IconSchema })
  }
  if (resolveRuntimeFileAccess(permissions).canTransferFiles) {
    tools.push({ id: 'files', title: 'Files', description: 'Manage device files', Icon: IconFolder })
  }
  return tools
}
