import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { listsProgram, listsShellCommand, type AccessRules } from '@/shared/model/settings/access-rules'
import {
  isAssistant,
  isAssistantToken,
  limitsPlace,
  rulesForAssistantsOf,
  type AssistantSubject
} from './assistant-rules'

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

/** An assistant's own token says with a scope whether it may run commands. What a workflow lacked was refused when it was saved. */
const lacksShellScope = ({ scopes }: AssistantSubject) =>
  isAssistantToken(scopes) && !scopes?.includes('machines:shell')

/** Whether the rules leave the token any command for this step, for a list of the steps it may use. */
export const mayUseShellStep = (subject: AssistantSubject, uses: string) =>
  !usesShell({ uses, with: {} }) ||
  (isAssistant(subject) && !lacksShellScope(subject) && rulesForAssistantsOf(subject).effective.shell !== 'off')

/**
 * Holds a token that controls machines, as an AI assistant does, to the rules for shell commands of the administrator
 * and of its owner. It covers every way such a token has to run a step, a saved workflow included. A command takes no
 * value from outside the workflow, so the definition has all of it.
 */
export const assertShellRules = (subject: AssistantSubject, step: ShellStep) => {
  if (!isAssistant(subject) || !usesShell(step)) return
  if (lacksShellScope(subject)) throw forbiddenError('This token needs the scope machines:shell.')
  const { administrator, effective } = rulesForAssistantsOf(subject)
  if (effective.shell === 'any' || (effective.shell === 'listed' && isListed(step, effective))) return
  const byAdministrator = administrator.shell === effective.shell
  if (effective.shell === 'off')
    throw forbiddenError(
      byAdministrator
        ? `The administrator turned shell commands off for AI assistants. Administrators change this under ${limitsPlace}.`
        : `Your own limits turn shell commands off for your AI assistants. You change them in the console under ${limitsPlace}.`
    )
  const unlisted =
    'This command is not on the administrator’s list for AI assistants. Commands with pipes, quotes or other shell syntax never are.'
  throw forbiddenError(
    byAdministrator
      ? `${unlisted} Administrators change the list under ${limitsPlace}.`
      : `${unlisted} Your own limits allow only listed commands. You change them in the console under ${limitsPlace}.`
  )
}
