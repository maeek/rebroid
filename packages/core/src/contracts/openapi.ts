import { z } from "zod";

/**
 * Describes a zod schema for an OpenAPI document by its input form, for
 * requests and answers alike, because the document describes what is sent.
 * `z.int()` allows safe integers only, which is not worth a limit in the
 * document. Nest's Swagger module takes it as its `standardSchemaConverter`.
 */
export const zodToOpenApi = (schema: unknown) => {
  if (!(schema instanceof z.ZodType)) return undefined;
  const {
    $schema: _,
    definitions,
    ...root
  } = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    io: "input",
    override: ({ jsonSchema }) => {
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER)
        delete jsonSchema.minimum;
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER)
        delete jsonSchema.maximum;
    },
  });
  return { schema: root, components: definitions as Record<string, unknown> };
};
