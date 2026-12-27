/** Turns an untrusted orchestrator response body into `T`, or throws. */
export type ResponseParser<T> = ((value: unknown) => T) | { parse: (value: unknown) => T }

export const parseResponse = <T>(value: unknown, parser: ResponseParser<T>): T =>
  typeof parser === 'function' ? parser(value) : parser.parse(value)
