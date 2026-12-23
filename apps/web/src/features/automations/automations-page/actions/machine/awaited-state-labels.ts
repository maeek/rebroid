import type { AwaitedMachineState } from '@rebroid/core/automation/target-capabilities'

/** The message keys of the states that a workflow can wait for. */
export const stateKeys = {
  running: 'running',
  'shut-off': 'shutOff',
  'guest-agent': 'guestAgent',
  healthy: 'healthy'
} as const satisfies Record<AwaitedMachineState, string>

/** Null for a state that no type of machine has. */
export const stateKey = (value: string) =>
  Object.hasOwn(stateKeys, value) ? stateKeys[value as AwaitedMachineState] : null
