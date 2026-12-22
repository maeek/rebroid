import {
  type ArgumentMetadata,
  BadRequestException,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
  ValidationPipe,
} from '@nestjs/common';
import type { ValidationError } from 'class-validator';

type Issues = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0];

/** The top-level fields an issue is about. zod reports unknown keys on the object that holds them. */
const fieldsOf = ({ path = [], ...issue }: Issues[number]) => {
  const [first] = path;
  if (first === undefined)
    return (issue as { keys?: string[] }).keys ?? ['body'];
  return [String(typeof first === 'object' ? first.key : first)];
};

/** Nest's own schema pipe, with the refused fields in the 400 answer. */
class SchemaPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({
      // Each message repeats its path, so a large refused body would get a larger answer.
      maxErrorMessagesLength: 10_000,
      exceptionFactory: (issues) =>
        new BadRequestException({
          message: this.formatIssueMessages(issues),
          fields: [...new Set(issues.flatMap(fieldsOf))],
        }),
    });
  }
}

/** Validates with the parameter's schema, or else its DTO class, and names the refused fields in the 400 answer. */
export class HttpValidationPipe extends ValidationPipe {
  private readonly schemas = new SchemaPipe();

  override transform(value: unknown, metadata: ArgumentMetadata) {
    // A request without a body is refused for the fields it lacks.
    if (metadata.schema) return this.schemas.transform(value ?? {}, metadata);
    return super.transform(value, metadata);
  }

  override createExceptionFactory() {
    const defaultFactory = super.createExceptionFactory();
    return (errors: ValidationError[] = []) => {
      const exception = defaultFactory(errors) as BadRequestException;
      return new BadRequestException({
        ...(exception.getResponse() as object),
        fields: errors.map(({ property }) => property),
      });
    };
  }
}
