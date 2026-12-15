import type { MessageValues } from './message-key'

/**
 * A translator for keys assembled at runtime, such as `errors.${code}`. The generated message types cannot model
 * a union of such keys without becoming too large, so each call site keeps its key set small and checked by its
 * own type, and this helper gives the lookup one loose signature.
 */
export type DynamicTranslator = (key: string, values?: MessageValues) => string

export const asDynamicTranslator = (translate: unknown) => translate as DynamicTranslator
