import {
  type ArgumentMetadata,
  BadRequestException,
  Injectable,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';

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

/**
 * Validates a parameter with its schema, and names the refused fields in the 400
 * answer. A parameter without one is passed on, a lone path or query value
 * always as text: a query parameter that is repeated arrives as a list.
 */
@Injectable()
export class HttpValidationPipe extends StandardSchemaValidationPipe {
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

  override async transform<T>(value: T, metadata: ArgumentMetadata) {
    // A request without a body is refused for the fields it lacks.
    if (metadata.schema) return super.transform(value ?? {}, metadata) as T;
    const { type, data, metatype } = metadata;
    const lone = (type === 'query' || type === 'param') && data !== undefined;
    return lone && metatype === String && value !== undefined
      ? (String(value) as T)
      : value;
  }
}
