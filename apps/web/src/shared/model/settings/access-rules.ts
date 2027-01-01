import { z } from 'zod'
import { assistantRuleIds, defaultAssistantRules, normalizeAssistantRules } from './assistant-rules'
import { defaultRunLimits, normalizeRunLimits } from './run-rules'

/** Which shell commands an AI assistant may run: none, those that are listed, or every one. */
export const shellRules = ['off', 'listed', 'any'] as const

/** What a shell reads as more than words. A command with one of these can do something else than it begins with. */
const shellSyntax = /[;&|<>`$(){}[\]*?!~#\\"'\p{Cc}]/u

export const commandListLimits = { entries: 100, length: 200 } as const

const words = (command: string) => command.trim().split(/\s+/).filter(Boolean)

const listedCommand = z
  .string()
  .trim()
  .min(1)
  .max(commandListLimits.length)
  .refine(command => !shellSyntax.test(command))

const commandList = z.array(listedCommand).max(commandListLimits.entries)

const rules = z.record(z.enum(assistantRuleIds), z.boolean())

/**
 * What an administrator decides about API tokens, the AI assistants that use them, and the management steps of
 * workflows that nobody starts by hand.
 */
export const accessRulesSchema = z.strictObject({
  /**
   * Whether a token of an administrator may use Docker containers that Rebroid did not create. An assistant has its own
   * rules for them.
   */
  dockerContainers: z.boolean(),
  /** What an assistant may do at most, whatever its token allows. */
  assistantRules: rules,
  shell: z.enum(shellRules),
  /** Beginnings of the commands that may run on Android devices, and in containers. */
  androidCommands: commandList,
  containerCommands: commandList,
  /** What the management steps of a scheduled run may do, and of one that a webhook started. */
  scheduleRules: rules,
  webhookRules: rules
})
export type AccessRules = z.infer<typeof accessRulesSchema>

/**
 * The listed commands only read, whatever follows them. Commands that also change something with other arguments, such
 * as `wm size` or `dumpsys battery`, are left out, and so are those that print any file or the environment.
 */
export const defaultAccessRules: AccessRules = {
  dockerContainers: false,
  assistantRules: defaultAssistantRules,
  shell: 'listed',
  androidCommands: [
    'df',
    'dumpsys activity activities',
    'dumpsys meminfo',
    'dumpsys window displays',
    'getprop',
    'id',
    'ls',
    'pm list',
    'pm path',
    'ps',
    'settings get',
    'settings list',
    'uname',
    'uptime'
  ],
  containerCommands: ['df', 'du', 'free', 'id', 'ls', 'ps', 'uname', 'uptime'],
  ...defaultRunLimits
}

/** Reads a stored document field by field, so one invalid value falls back alone. */
export const normalizeAccessRules = (value: unknown): AccessRules => {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const { shape } = accessRulesSchema
  const dockerContainers = shape.dockerContainers.safeParse(stored.dockerContainers).data ?? false
  return {
    dockerContainers,
    assistantRules: normalizeAssistantRules(stored.assistantRules, {
      actions: stored.assistantActions,
      dockerContainers
    }),
    shell: shape.shell.safeParse(stored.shell).data ?? defaultAccessRules.shell,
    androidCommands: shape.androidCommands.safeParse(stored.androidCommands).data ?? defaultAccessRules.androidCommands,
    containerCommands:
      shape.containerCommands.safeParse(stored.containerCommands).data ?? defaultAccessRules.containerCommands,
    ...normalizeRunLimits(stored)
  }
}

const beginningOf = (command: readonly string[], listed: readonly string[]) =>
  listed.find(entry => {
    const beginning = words(entry)
    return beginning.length > 0 && beginning.every((word, index) => command[index] === word)
  })

/** The entry of a list that already allows what somebody types. */
export const allowingEntry = (command: string, listed: readonly string[]) => beginningOf(words(command), listed)

/** Whether a command of a device's shell is listed. One with shell syntax never is. */
export const listsShellCommand = (command: string, listed: readonly string[]) =>
  !shellSyntax.test(command) && allowingEntry(command, listed) !== undefined

/** Whether a program with its arguments is listed. No shell reads them, so they may hold any character. */
export const listsProgram = (command: readonly string[], listed: readonly string[]) =>
  beginningOf(command, listed) !== undefined

/** Whether a command can be in a list. */
export const canListCommand = (command: string) => listedCommand.safeParse(command).success

/** The commands of a text, one in each line. */
export const commandLines = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map(line => words(line).join(' '))
      .filter(Boolean)
  )
]
