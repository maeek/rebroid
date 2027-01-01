import 'server-only'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { z } from 'zod'

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

/** What a tool answers. With `isError` the assistant reads what went wrong and can do something about it. */
export type ToolAnswer = { content: Content[]; isError?: true }

/** One call: the account and token behind it, and the token itself, which keys the digest of a repeated request. */
export type ToolCall = { actor: ApiTokenActor; credential: string; signal: AbortSignal }

type ToolDefinition<Input extends z.ZodObject> = {
  name: string
  title: string
  /** Read by the assistant, with every conversation. */
  description: string
  /** The scope that the token needs besides `machines:control`. A token without it is not told of the tool. */
  scope?: ApiTokenScope
  /** What the administrator has to allow. What the tool calls checks it again: a client may still know the tool. */
  rule?: AssistantRuleId
  input: Input
  /** Clients ask the person before a tool that is destructive. */
  hints: { readOnly: boolean; destructive?: boolean; idempotent?: boolean }
  /** What the audit log keeps of a call: never what somebody typed. */
  audit?: (input: z.output<Input>) => Record<string, unknown>
  run: (input: z.output<Input>, call: ToolCall) => Promise<ToolAnswer>
}
export type Tool = Omit<ToolDefinition<z.ZodObject>, 'audit' | 'run'> & {
  audit: (input: unknown) => Record<string, unknown>
  /** Takes an input that `input` has parsed. */
  run: (input: unknown, call: ToolCall) => Promise<ToolAnswer>
}

export const defineTool = <Input extends z.ZodObject>({ audit, run, ...tool }: ToolDefinition<Input>): Tool => ({
  ...tool,
  audit: input => audit?.(input as z.output<Input>) ?? {},
  run: (input, call) => run(input as z.output<Input>, call)
})

export const text = (value: string): ToolAnswer => ({ content: [{ type: 'text', text: value }] })
export const json = (value: unknown) => text(JSON.stringify(value))
export const failure = (message: string): ToolAnswer => ({ ...text(message), isError: true })
