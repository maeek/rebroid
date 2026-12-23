import { z } from "zod";

type Shape = z.ZodRawShape;

/** An answer: unknown fields are dropped. */
export const named = <S extends Shape>(id: string, shape: S) =>
  z.object(shape).meta({ id });

/**
 * Text of which the document lists the known values. A reader takes any, so
 * that a new value does not fail the whole answer.
 */
export const openEnum = <const Value extends string>(
  values: readonly Value[],
): z.ZodType<Value> => {
  const text: z.ZodType = z.string().meta({ enum: [...values] });
  return text as z.ZodType<Value>;
};

/** A request body or a part of one: unknown fields are refused. */
export const request = <S extends Shape>(id: string, shape: S) =>
  z.strictObject(shape).meta({ id });

/**
 * Builds the shapes that are both answered and sent, from one list of fields
 * that is called with each side. Only the request side has limits, because
 * what was made outside Rebroid may exceed them.
 */
export interface Side {
  object<S extends Shape>(id: string, shape: S): z.ZodObject<S>;
  text(max: number, min?: number): z.ZodType<string, string>;
  int(min: number, max: number): z.ZodType<number, number>;
  list<T extends z.ZodType>(item: T, max: number): z.ZodArray<T>;
}

export const answerSide: Side = {
  object: named,
  text: () => z.string(),
  int: () => z.number(),
  list: (item) => z.array(item),
};

/** The request of `NetworkDto` is `NetworkInputDto`: two schemas must never share an id. */
export const requestSide: Side = {
  object: (id, shape) => request(id.replace(/Dto$/, "InputDto"), shape),
  text: (max, min = 0) => z.string().trim().min(min).max(max),
  int: (min, max) => z.int().min(min).max(max),
  list: (item, max) => z.array(item).max(max),
};
