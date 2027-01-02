import { IconBraces, IconBrandClaude, IconBrandOpenai } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import type { AssistantTool } from '@/shared/contracts/assistant'

/** The logo of an AI tool in its own color. The braces stand for a tool without one. */
export const AssistantLogo = ({ tool, className = 'size-8' }: { tool: AssistantTool; className?: string }) => {
  if (tool === 'claudeCode')
    return (
      <IconBrandClaude
        aria-hidden
        className={cn('shrink-0', className)}
        color='#d97757'
      />
    )
  const Logo = tool === 'codex' ? IconBrandOpenai : IconBraces
  return (
    <Logo
      aria-hidden
      className={cn('shrink-0', tool === 'codex' ? 'text-foreground' : 'text-foreground-muted', className)}
      stroke={1.5}
    />
  )
}
