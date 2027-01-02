import type { AssistantAccess } from '@/shared/model/settings/assistant-access'
import type { AssistantRules } from '@/shared/model/settings/assistant-rules'

/** The AI tools whose setup the console writes. `other` is the format that most of them share. */
export const assistantTools = ['claudeCode', 'codex', 'other'] as const
export type AssistantTool = (typeof assistantTools)[number]

/** An AI assistant that a person connected. Its token opens the MCP server and nothing else. */
export interface AssistantSummary {
  id: string
  name: string
  tool: AssistantTool
  /** Null for everything that the administrator allows. */
  access: AssistantAccess | null
  createdAt: number
  expiresAt: number
  lastUsedAt: number | null
}

export interface ConnectAssistantInput {
  name: string
  tool: AssistantTool
  access: AssistantAccess | null
  expiryDays: number
}

/** The name, and the single rules and the shell that somebody changed. */
export type AssistantChange = {
  name?: string
  assistantRules?: Partial<AssistantRules>
  shell?: AssistantAccess['shell']
}

/** An assistant with the person it belongs to, for administrators. */
export type OwnedAssistant = AssistantSummary & { owner: { id: string; name: string } }
