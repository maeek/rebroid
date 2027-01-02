import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { listsProgram, listsShellCommand, type AccessRules } from '@/shared/model/settings/access-rules'
import { isAssistant, limitsOf, whoLifts, wordsOfAssistant, type AssistantSubject } from './assistant-rules'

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

/** Whether the limits leave the assistant any command for this step, for a list of the steps it may use. */
export const mayUseShellStep = (subject: AssistantSubject, uses: string) =>
  !usesShell({ uses, with: {} }) ||
  (isAssistant(subject) && limitsOf(subject).assistants.every(({ access }) => access.shell !== 'off'))

/**
 * Holds an AI assistant to the rules for shell commands of the administrator and to its own. It covers every way that it
 * has to run a step, a saved workflow included. A command takes no value from outside the workflow, so the definition
 * has all of it.
 */
export const assertShellRules = (subject: AssistantSubject, step: ShellStep) => {
  if (!isAssistant(subject) || !usesShell(step)) return
  const { administrator, assistants } = limitsOf(subject)
  for (const { name, access } of assistants) {
    const { shell } = access
    if (shell === 'any' || (shell === 'listed' && isListed(step, administrator))) continue
    const byAdministrator = administrator.shell === shell
    const own = `${wordsOfAssistant(name)} may run ${shell === 'off' ? 'no shell commands' : 'only listed commands'}.`
    throw forbiddenError(
      [
        ...(shell === 'listed'
          ? [
              'This command is not on the administrator’s list for AI assistants. Commands with pipes, quotes or other shell syntax never are.'
            ]
          : []),
        ...(byAdministrator && shell === 'off'
          ? ['The administrator turned shell commands off for AI assistants.']
          : []),
        ...(byAdministrator ? [] : [own]),
        whoLifts(byAdministrator)
      ].join(' ')
    )
  }
}
