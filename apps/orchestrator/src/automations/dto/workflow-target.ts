import { workflowTargetSchema } from '@rebroid/core/automation/targets';
import { applyDecorators } from '@nestjs/common';
import type { ApiPropertyOptions } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';
import { zodToOpenApi } from '../../common/zod-to-openapi';

/** The target schema as the property of a DTO class. */
export const workflowTargetOpenApi = zodToOpenApi(workflowTargetSchema, {
  schemaType: 'input',
})?.schema as ApiPropertyOptions;

/** Checks a DTO property with the target schema and keeps what the schema reads. */
export const IsWorkflowTarget = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) => {
      const parsed = workflowTargetSchema.safeParse(value);
      return parsed.success ? parsed.data : value;
    }),
    ValidateBy({
      name: 'isWorkflowTarget',
      validator: {
        validate: (value) => workflowTargetSchema.safeParse(value).success,
        defaultMessage: () =>
          'target must name a device by its id, a virtual machine by its hostId and uuid, or a container by its name',
      },
    }),
  );
