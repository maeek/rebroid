import "reflect-metadata";

import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { WsAdapter } from "@nestjs/platform-ws";
import { SwaggerModule } from "@nestjs/swagger";
import helmet from "@fastify/helmet";
import { LogController } from "fastify";
import { AppModule } from "./modules/app.module";
import { buildOpenApiDocument } from "./openapi-document";
import { acceptFiles } from "./request-bodies";
import { SidecarConfigService } from "./modules/shared/sidecar-config.service";
import { startupLogLevel } from "./modules/shared/sidecar-log-level.service";
import { PinoNestLogger } from "./modules/shared/pino-nest-logger";
import {
  ProcessFaultGuard,
  startEventLoopWatchdog,
} from "./process-fault-guard";

const faults = new ProcessFaultGuard().install();

async function bootstrap() {
  const level = startupLogLevel();
  // One line per completed request, at debug; Fastify's own request logging writes two at info.
  const adapter = new FastifyAdapter({
    logController: new LogController({ disableRequestLogging: true }),
    logger: {
      level,
      // Every line names its service, as every Rebroid process does, in place of pid and hostname.
      base: { service: "display-sidecar" },
      serializers: {
        req: (request: { method: string; url: string }) => ({
          method: request.method,
          url: request.url.split("?")[0],
        }),
      },
    },
    requestIdHeader: "x-request-id",
  });
  adapter.getInstance().addHook("onResponse", (request, reply, done) => {
    request.log.debug(
      { req: request, res: reply, responseTime: reply.elapsedTime },
      "request completed",
    );
    done();
  });
  acceptFiles(adapter.getInstance());
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    adapter,
    { bufferLogs: true, logger: new PinoNestLogger(adapter.getInstance().log) },
  );
  faults.setShutdown(() => app.close());
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableShutdownHooks();
  await app.register(helmet);

  const config = app.get(SidecarConfigService);
  if (config.enableApiDocs) {
    SwaggerModule.setup("docs", app, buildOpenApiDocument(app), {
      jsonDocumentUrl: "docs/openapi.json",
      yamlDocumentUrl: "docs/openapi.yaml",
    });
  }

  const port = config.port;
  await app.listen({ port, host: config.bindHost });
  startEventLoopWatchdog();
}

void bootstrap().catch((error: unknown) => {
  faults.fatal("bootstrap failed", error);
});
