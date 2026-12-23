import type { z } from 'zod';
import { HttpValidationPipe } from '../http-validation.pipe';

const pipe = new HttpValidationPipe();

/** Checks a value as a route with this schema does: resolves to what the handler gets, or rejects with the 400 answer. */
export const validateRequest = async <S extends z.ZodType>(
  schema: S,
  value: unknown,
  type: 'body' | 'query' = 'body',
) => (await pipe.transform(value, { type, schema })) as z.output<S>;
