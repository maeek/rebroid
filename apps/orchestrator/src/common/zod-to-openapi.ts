import type { Type } from '@nestjs/common';
import { ApiSchema } from '@nestjs/swagger';
import { zodToOpenApi } from '@rebroid/core/contracts/openapi';
import type { z } from 'zod';

/**
 * The components of a schema that no route takes or answers, such as what a
 * raw route sends, for `@ApiExtraModels`. That takes only classes, so each
 * component is an empty class with the schema as its `@ApiSchema`.
 */
export const extraModelsOf = (schema: z.ZodType): Type[] => {
  const converted = zodToOpenApi(schema);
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
