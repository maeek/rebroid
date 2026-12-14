/**
 * A count with its noun, such as "1 container" or "3 containers". The plural defaults to the singular plus "s".
 * `locale` groups the count's digits for the reader's locale, such as "1,204 errors".
 */
export const countLabel = (
  count: number,
  singular: string,
  plural = `${singular}s`,
  { locale = false }: { locale?: boolean } = {}
) => `${locale ? count.toLocaleString() : count} ${count === 1 ? singular : plural}`
