import type { Type } from '@nestjs/common';
import { ApiSchema, type SwaggerDocumentOptions } from '@nestjs/swagger';
import { z } from 'zod';

type Converter = NonNullable<SwaggerDocumentOptions['standardSchemaConverter']>;

/**
 * Describes a zod schema by its input form, for requests and answers alike,
 * because the document describes what is sent. `z.int()` allows safe integers
 * only, which is not worth a limit in the document.
 */
export const zodToOpenApi: Converter = (schema) => {
  if (!(schema instanceof z.ZodType)) return undefined;
  const {
    $schema: _,
    definitions,
    ...root
  } = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'input',
    override: ({ jsonSchema }) => {
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER)
        delete jsonSchema.minimum;
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER)
        delete jsonSchema.maximum;
    },
  });
  return { schema: root, components: definitions as Record<string, unknown> };
};

/**
 * The components of a schema that no route takes or answers, such as what a
 * raw route sends, for `@ApiExtraModels`. That takes only classes, so each
 * component is an empty class with the schema as its `@ApiSchema`.
 */
export const extraModelsOf = (schema: z.ZodType): Type[] => {
  const converted = zodToOpenApi(schema, { schemaType: 'output' });
  const components = JSON.parse(
    JSON.stringify(converted?.components ?? {}).replaceAll(
      '#/definitions/',
      '#/components/schemas/',
    ),
  ) as Record<string, object>;
  return Object.entries(components).map(([name, component]) => {
    class ExtraModel {}
    // Nest starts from an object without properties.
    const options = { type: undefined, properties: undefined, ...component };
    ApiSchema({ ...options, name } as Parameters<typeof ApiSchema>[0])(
      ExtraModel,
    );
    return ExtraModel;
  });
};
