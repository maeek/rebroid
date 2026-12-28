/** How long a command on the device may take. */
export const commandTimeout = {
  kind: 'duration',
  name: 'timeoutMs',
  label: 'fields.timeout',
  default: 10_000,
  min: 100,
  max: 120_000
} as const
