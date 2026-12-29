import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { listsProgram, listsShellCommand, type AccessRules } from '@/shared/model/settings/access-rules'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

type ShellStep = { uses: string; with: Record<string, unknown> }

/** Whether the step runs a command that somebody wrote, or lets the device agent do so. */
const usesShell = ({ uses, with: input }: ShellStep) =>
  uses === 'android.adbShell' ||
  uses === containerCommandUses ||
  (uses === 'ai.run' && input.rawShellPolicy === 'allowlisted')

const isListed = ({ uses, with: input }: ShellStep, { androidCommands, containerCommands }: AccessRules) => {
  // The device agent has a list of its own, which only reads.
  if (uses === 'ai.run') return true
  const { command } = input
  if (uses === 'android.adbShell') return typeof command === 'string' && listsShellCommand(command, androidCommands)
  return (
    Array.isArray(command) &&
    command.every(part => typeof part === 'string') &&
    listsProgram(command, containerCommands)
  )
}

/** Whether the rules leave the token any command for this step, for a list of the steps it may use. */
export const mayUseShellStep = (scopes: readonly ApiTokenScope[], uses: string) =>
  !usesShell({ uses, with: {} }) || (scopes.includes('machines:shell') && readAccessRules().shell !== 'off')

const refuse = (message: string) => new PublicActionError(message, { code: 'forbidden', status: 403 })

/**
 * Holds a token that controls machines, as an AI assistant does, to the administrator's rules for shell commands. It
 * covers every way such a token has to run a step, a saved workflow included. A command takes no value from outside
 * the workflow, so the definition has all of it.
 */
export const assertShellRules = (scopes: readonly ApiTokenScope[] | undefined, step: ShellStep) => {
  if (!scopes?.includes('machines:control') || !usesShell(step)) return
  if (!scopes.includes('machines:shell')) throw refuse('This token needs the scope machines:shell.')
  const rules = readAccessRules()
  if (rules.shell === 'any') return
  if (rules.shell === 'off') throw refuse('The administrator turned shell commands off for AI assistants.')
  if (!isListed(step, rules))
    throw refuse(
      'This command is not on the administrator’s list for AI assistants. Commands with pipes, quotes or other shell syntax never are.'
    )
}
