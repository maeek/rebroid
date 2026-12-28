import type { ModuleMetadata, Provider } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { FeatureFlagsGuard } from '../feature-flags.guard';
import { FeatureFlagsService } from '../feature-flags.service';

interface ServedControllers {
  controllers: ModuleMetadata['controllers'];
  providers?: Provider[];
  /** Answers for the features. The guard that asks is installed only with it. */
  features?: Partial<FeatureFlagsService>;
  prefix?: string;
  logger?: false;
  beforeInit?: (server: NestFastifyApplication) => unknown;
}

/**
 * Serves controllers with the validation pipe of the real application
 * (`configureFastifyPlatform`). Nest's plain `ValidationPipe` would let a body
 * with a schema through unchecked.
 */
export const serveControllers = async ({
  controllers,
  providers = [],
  features,
  prefix,
  logger,
  beforeInit,
}: ServedControllers) => {
  const module = await Test.createTestingModule({
    controllers,
    providers: features
      ? [...providers, { provide: FeatureFlagsService, useValue: features }]
      : providers,
  }).compile();
  const server = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger },
  );
  if (prefix) server.setGlobalPrefix(prefix);
  if (features)
    server.useGlobalGuards(
      new FeatureFlagsGuard(
        new Reflector(),
        module.get<FeatureFlagsService>(FeatureFlagsService),
      ),
    );
  server.useGlobalPipes(new HttpValidationPipe());
  await beforeInit?.(server);
  await server.init();
  await server.getHttpAdapter().getInstance().ready();
  return server;
};
