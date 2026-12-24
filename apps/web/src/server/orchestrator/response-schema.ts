import { z } from 'zod'

/** Turns an untrusted orchestrator response body into `T`, or throws. */
export type ResponseParser<T> = ((value: unknown) => T) | { parse: (value: unknown) => T }

type ObjectOutput<Shape extends z.ZodRawShape> = z.output<z.ZodObject<Shape>>
type MissingKeys<T, Shape> = Exclude<keyof T, keyof Shape>
type IncompatibleKeys<T, Output> = {
  [K in keyof T]-?: K extends keyof Output ? ([T[K]] extends [Output[K]] ? never : K) : never
}[keyof T]

/**
 * Fails to compile when the contract type `T` is not assignable to the shape's output,
 * or when the shape omits one of `T`'s top-level keys. The error names the offending keys.
 */
type ContractShapeCheck<T, Shape extends z.ZodRawShape> = [MissingKeys<T, Shape>] extends [never]
  ? [T] extends [ObjectOutput<Shape>]
    ? unknown
    : { incompatibleContractKeys: IncompatibleKeys<T, ObjectOutput<Shape>> }
  : { missingContractKeys: MissingKeys<T, Shape> }

/**
 * Builds a response schema for the contract type `T`. The shape must list every top-level key of `T`
 * with a compatible schema, so it fails to compile when the generated contract changes.
 * The object keeps unknown keys, so fields the shape checks only loosely still reach callers.
 * Only for answers without a schema in `@rebroid/core/contracts`: automations, diagnostics, system resources,
 * service logs, the security audit and the live stream's token.
 */
export const contractObject =
  <T>() =>
  <Shape extends z.ZodRawShape>(shape: Shape & ContractShapeCheck<T, Shape>): z.ZodType<T> =>
    // The check above proves T is assignable to the validated output; the loose object returns the rest unchanged.
    z.looseObject(shape) as unknown as z.ZodType<T>

/** A nested JSON object of an automation or a diagnostics answer, whose fields web forwards or reads defensively. */
export const jsonObject = z.custom<object>(
  value => typeof value === 'object' && value !== null && !Array.isArray(value),
  'Expected an object'
)

export const parseResponse = <T>(value: unknown, parser: ResponseParser<T>): T =>
  typeof parser === 'function' ? parser(value) : parser.parse(value)
