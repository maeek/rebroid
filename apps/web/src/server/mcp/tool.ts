import 'server-only'
import { z } from 'zod'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

/** What a tool answers. With `isError` the assistant reads what went wrong and can do something about it. */
export type ToolAnswer = { content: Content[]; isError?: true }

/** One call: the account and token behind it, and the token itself, which keys the digest of a repeated request. */
export type ToolCall = { actor: ApiTokenActor; credential: string; signal: AbortSignal }

/** A call while its tool runs, which says what the audit log should know once it found it, such as the machine of a name. */
export type RunningCall = ToolCall & { about: (details: Record<string, unknown>) => void }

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
  run: (input: z.output<Input>, call: RunningCall) => Promise<ToolAnswer>
}
export type Tool = Omit<ToolDefinition<z.ZodObject>, 'audit' | 'run'> & {
  audit: (input: unknown) => Record<string, unknown>
  /** Takes an input that `input` has parsed. */
  run: (input: unknown, call: RunningCall) => Promise<ToolAnswer>
}

export const defineTool = <Input extends z.ZodObject>({ audit, run, ...tool }: ToolDefinition<Input>): Tool => ({
  ...tool,
  audit: input => audit?.(input as z.output<Input>) ?? {},
  run: (input, call) => run(input as z.output<Input>, call)
})

export const text = (value: string): ToolAnswer => ({ content: [{ type: 'text', text: value }] })
export const failure = (message: string): ToolAnswer => ({ ...text(message), isError: true })

/**
 * Fields of inputs. Each client sends their schema with every conversation, so a limit that only keeps nonsense out is
 * checked here and not told.
 */
export const textField = (longest = 300) =>
  z.string().refine(value => value.length > 0 && value.length <= longest, `Send 1 to ${longest} characters.`)
/** Names, or paths of fields. */
export const namesField = z
  .array(textField(120))
  .refine(names => names.length > 0 && names.length <= 40, 'Send 1 to 40.')
export const idField = z.string().refine(value => z.uuid().safeParse(value).success, 'This is no id.')
export const recordField = <Value extends z.ZodType>(value: Value) =>
  z.looseObject({}).pipe(z.record(textField(120), value))
export const countField = z
  .number()
  .refine(value => Number.isSafeInteger(value) && value >= 0, 'Send a whole number from 0.')
export const detailField = z.enum(['short', 'full']).default('short')
export const keyField = z
  .string()
  .refine(value => /^[!-~]{1,128}$/.test(value), 'Send 1 to 128 characters of ASCII without spaces.')
  .describe('New random text for each change. The same one again only if you got no answer.')
