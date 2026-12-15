import type { MessageKeys, Messages, NestedKeyOf } from 'next-intl'

/** A full message path such as `errors.password.tooShort`, checked against the English messages. */
export type MessageKey = MessageKeys<Messages, NestedKeyOf<Messages>>

/** ICU arguments for a message. Dates and rich text are not carried across the server boundary. */
export type MessageValues = Record<string, string | number>
