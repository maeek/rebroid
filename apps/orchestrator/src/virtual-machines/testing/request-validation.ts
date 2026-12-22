import { HttpValidationPipe } from '../../common/http-validation.pipe';

/**
 * The pipe of the real application (`configureFastifyPlatform`). Nest's plain
 * `ValidationPipe` would let a body with a schema through unchecked.
 */
export const requestValidation = () =>
  new HttpValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });
