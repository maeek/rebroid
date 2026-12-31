import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import {
  configureFastifyPlatform,
  createOrchestratorApplication,
} from './platform/http-platform';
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

  await registerRawRoutes(app);
  app.enableShutdownHooks();

  const port = config.getOrThrow<number>('app.port');
  await app.listen(port, config.getOrThrow<string>('app.bindHost'));
}

void bootstrap();
