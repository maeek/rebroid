import { ConfigService } from '@nestjs/config';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import {
  configureFastifyPlatform,
  createOrchestratorApplication,
} from './platform/http-platform';
import { buildOpenApiDocument } from './platform/openapi-document';
import { registerRawRoutes } from './raw-routes/register-raw-routes';

async function bootstrap() {
  const app = await createOrchestratorApplication(AppModule);
  const config = app.get(ConfigService);
  await configureFastifyPlatform(app);

  if (!config.get<string>('app.sharedSecret')) {
    throw new Error(
      'The orchestrator API needs a shared secret. The Docker entrypoint creates one automatically; bare local runs should set ORCHESTRATOR_SHARED_SECRET.',
    );
  }

  if (config.get<boolean>('app.enableApiDocs')) {
    SwaggerModule.setup('docs', app, buildOpenApiDocument(app), {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  await registerRawRoutes(app);
  app.enableShutdownHooks();

  const port = config.getOrThrow<number>('app.port');
  await app.listen(port, config.getOrThrow<string>('app.bindHost'));
}

void bootstrap();
