import type { AppPath } from './pages'
import type { Route } from 'next'

type ParamsOf<Path extends string> = Path extends `${string}[${infer Name}]${infer Rest}`
  ? { [Key in Name | keyof ParamsOf<Rest>]: string }
  : Record<never, string>
type Arguments<Path extends string> = keyof ParamsOf<Path> extends never ? [] : [params: ParamsOf<Path>]

/** The address of a page, with its parameters encoded. Typed routes accept a wrong segment after a parameter; this does not. */
export const pagePath = <Path extends AppPath>(page: Path, ...[params]: Arguments<Path>): Route => {
  const values: Record<string, string> = params ?? {}
  return page.replace(/\[(\w+)\]/g, (_, name: string) => encodeURIComponent(values[name])) as Route
}

/** Adds a query to a page's address. Empty values are left out. */
export const withQuery = (route: Route, query: URLSearchParams | Record<string, string | null | undefined>): Route => {
  const params =
    query instanceof URLSearchParams
      ? query
      : new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1])))
  const text = params.toString()
  return text ? `${route}?${text}` : route
}

/** Points at a part of a page. */
export const withHash = (route: Route, hash: string): Route => `${route}#${encodeURIComponent(hash)}` as Route
