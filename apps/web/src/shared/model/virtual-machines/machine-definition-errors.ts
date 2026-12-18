/**
 * The key of a refused part of a hardware change in an action's `fieldErrors`: `<deviceId>/<field>`, `<deviceId>/`
 * for a whole device and `/<field>` for the resources (`/vcpus`, `/memoryMiB`) or `/` for the whole change. The
 * device id is the id of an existing device, or the name the change gave an added device. Each value lists the
 * refusal codes for that key.
 */
export const definitionErrorKey = (deviceId: string | null, field: string | null) => `${deviceId ?? ''}/${field ?? ''}`

/** The device id and field a `fieldErrors` key of a hardware change names. */
export const parseDefinitionErrorKey = (key: string): { deviceId: string | null; field: string | null } => {
  const split = key.lastIndexOf('/')
  const deviceId = key.slice(0, Math.max(split, 0))
  const field = key.slice(split + 1)
  return { deviceId: deviceId === '' ? null : deviceId, field: field === '' ? null : field }
}

/** Groups refusals by their key, keeping each code once. */
export const groupDefinitionErrors = (
  errors: readonly { deviceId: string | null; field: string | null; code: string }[]
) => {
  const grouped: Record<string, string[]> = {}
  for (const { deviceId, field, code } of errors) {
    const codes = (grouped[definitionErrorKey(deviceId, field)] ??= [])
    if (!codes.includes(code)) codes.push(code)
  }
  return grouped
}
