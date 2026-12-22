import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/** Names the refused fields in the 400 answer. */
export class HttpValidationPipe extends ValidationPipe {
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
