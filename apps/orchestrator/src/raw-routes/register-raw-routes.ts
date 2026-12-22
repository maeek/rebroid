import websocket from '@fastify/websocket';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { websocketMaxPayload } from '../common/websocket-frame-limit';
import { RAW_ROUTES, type RawRoutes } from './contracts/raw-routes.port';

/** Call once, before the application listens. */
export const registerRawRoutes = async (app: NestFastifyApplication) => {
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(websocket, {
    options: { maxPayload: websocketMaxPayload },
  });
  for (const register of app.get<RawRoutes[]>(RAW_ROUTES))
    await register(fastify);
};
