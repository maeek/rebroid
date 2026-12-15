import 'server-only'
import { getFormatter, getLocale } from 'next-intl/server'
import { createFormatters } from './formatters'

/** The shared display formatters for Server Components, in the request's language and time zone. */
export const getFormatters = async () => createFormatters(await getLocale(), await getFormatter())
