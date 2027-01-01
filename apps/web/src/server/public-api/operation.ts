import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import type { PermissionId } from '@/shared/permissions/permissions'
import type { ManagedKind, ManagementAction } from '@rebroid/core/automation/management/action'

export type OperationContext = {
  /** With a token for a request of its own, and perhaps without one for a step of a workflow. */
  actor: OperationActor
  params: Record<string, string>
  requestId: string
  request: Request
  url: URL
}

/** An id or a name. The digests of images and the names of containers and volumes have colons and dots. */
const pathValue = /^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,254}$/

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

/** What an AI assistant does with an operation. */
export type AssistantAction = {
  /** What the administrator has to allow. */
  rule: AssistantRuleId
  /** What it is called over MCP, such as `vm.create`. Left out where a tool of its own does the same. */
  name?: string
  /** What it changes can be gone for good, so that it runs only through the tool that says so. */
  losesData?: true
  /** The fields of the body that make it this action, for an operation that does several things. */
  when?: Readonly<Record<string, unknown>>
  /** Fields of the body that do more than the action itself when they are true, each with the rule for it. */
  also?: Readonly<Record<string, AssistantRuleId>>
  /** Only an administrator can do it, so that others are not offered it. */
  administrator?: true
  /** The permissions that do it, one of them being enough. Without them those of the rule count. */
  permissions?: readonly PermissionId[]
  /** The answer holds something that is as good as a password, so that it is never kept to be given again. */
  secret?: true
  /** What an assistant has to know besides the summary. */
  description?: string
  /**
   * For a GET: the fields that answer what is usually asked, in the order to print them. The rest is named and given
   * on request. They are those of the object, or of one item when the answer is a list or a page of `items`. A dotted
   * path reaches into an object (`engine.version`), and into each item of a list (`networks.name`).
   */
  short?: readonly string[]
  /** What a workflow has to know to do it as a step. Most actions need nothing here. */
  workflow?: WorkflowFacet
}

/** How to follow work that goes on after the operation answered. */
export type Follow = {
  /** The name of the action that reads how it goes. */
  read: string
  /** Its path params, from the answer and the params of the operation. */
  params: (answer: unknown, sent: Readonly<Record<string, string>>) => Record<string, string>
  /** Gets `undefined` for an object that is not there any more. */
  state: (read: unknown) => FollowState
  /** At the end there is nothing left to read, so that a later step cannot use what the reading answers. */
  withoutOutputs?: true
}
export type FollowState = {
  done: boolean
  /** Why the work ended without doing what it should. */
  failed?: string
  /** From 0 to 100. */
  progress?: number
}

/** What a field that is called like an id names, or that it names nothing. `written` takes no values from elsewhere. */
export type StepFieldFact = ManagedKind | 'plain' | 'secret' | 'written' | 'left-out'

export type WorkflowFacet =
  | {
      /** Why it is no step. */
      not: 'helps-writing' | 'needs-a-person' | 'answers-a-secret' | 'ends-the-run'
    }
  | {
      /** Required for an operation that can answer before its work is done. */
      done?: 'at-once' | Follow
      /** Required for one that creates something. Null when no later step can name it. */
      creates?: (NonNullable<ManagementAction['creates']> & { kind?: ManagedKind }) | null
      heldMachine?: ManagementAction['heldMachine']
      twin?: string
      rare?: true
      /** It needs an API token or a run, so a person cannot try it from the editor. */
      onlyInRun?: true
      /** Facts about fields, by their path in the body. */
      fields?: Readonly<Record<string, StepFieldFact>>
      /** What the lists of the answer hold, by their path there. An answer that is a list itself is `items`. */
      lists?: Readonly<Record<string, ManagedKind>>
    }

type Contract<B extends z.ZodType> = {
  /** One action, or the several that the body tells apart. */
  assistant: AssistantAction | readonly AssistantAction[]
  multipart?: boolean
  body?: B
  query?: z.ZodObject
  response: z.ZodType
  /** What the reference says besides the summary. */
  description?: string
  /** Another scope that the operation needs for some requests. */
  scopeNote?: string
  /** Scopes of which the token needs one besides that of the operation. */
  besides?: readonly ApiTokenScope[]
  status?: number
}

/**
 * A scope to use machines allows nothing alone, as it did when only workflows had a use for it. To start or stop a
 * machine, a token has to control machines too, or may change them anyway.
 */
const besidesUse: Partial<Record<ApiTokenScope, readonly ApiTokenScope[]>> = {
  'virtual-machines:use': ['machines:control', 'virtual-machines:write'],
  'container-workspaces:use': ['machines:control', 'container-workspaces:write'],
  'containers:use': ['machines:control', 'docker:write']
}

type AnyOf = readonly ApiTokenScope[]

/**
 * The scopes of v1.0.0 give what they gave then. What came later and matters needs one that no token had, and an
 * assistant has the rules of the administrator instead.
 */
export const besidesDeviceContent: AnyOf = ['machines:control', 'apps:files']
export const besidesMachineDetails: AnyOf = ['machines:control', 'virtual-machines:write']
export const besidesPlatform: AnyOf = ['machines:control', 'platform:manage']

export function scopedMethod(method: Method, scope: ApiTokenScope, besides = besidesUse[scope]) {
  return <B extends z.ZodType>(
    path: string,
    summary: string,
    contract: Contract<B>,
    handle: (ctx: OperationContext, body: z.output<B>) => unknown
  ) => {
    const inputSchema = contract.body ?? z.undefined()
    const segments = path.slice(1).split('/')
    return {
      method,
      path,
      scope,
      summary,
      ...contract,
      besides: contract.besides ?? besides,
      match(parts: string[]) {
        if (parts.length !== segments.length) return null
        const params: Record<string, string> = {}
        for (const [i, segment] of segments.entries()) {
          if (segment.startsWith('{')) {
            if (!pathValue.test(parts[i])) return null
            params[segment.slice(1, -1)] = parts[i]
          } else if (segment !== parts[i]) return null
        }
        return params
      },
      async execute(ctx: OperationContext, input: unknown) {
        const parsed = inputSchema.safeParse(input)
        if (!parsed.success)
          throw new PublicActionError('The request does not match the documented input.', {
            code: 'validation',
            status: 400
          })
        return contract.response.parse(await handle(ctx, parsed.data as z.output<B>))
      }
    }
  }
}

export function resource(read: ApiTokenScope, write: ApiTokenScope, besides?: AnyOf) {
  return {
    get: scopedMethod('GET', read, besides),
    post: scopedMethod('POST', write, besides),
    patch: scopedMethod('PATCH', write, besides),
    delete: scopedMethod('DELETE', write, besides)
  }
}

export async function actionData<T>(result: Promise<ActionResult<T>>) {
  const value = await result
  if (value.ok) return value.data
  throw new PublicActionError(value.error.message, value.error)
}
