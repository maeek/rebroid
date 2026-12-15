import { getFormatter, getLocale } from 'next-intl/server'
import 'server-only'
import { createFormatters } from './formatters'

/** The shared display formatters for Server Components, in the request's language and time zone. */
export const getFormatters = async () => createFormatters(await getLocale(), await getFormatter())
