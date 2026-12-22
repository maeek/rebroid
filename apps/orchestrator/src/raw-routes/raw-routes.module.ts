import { Module } from '@nestjs/common';
import { RAW_ROUTES, type RawRoutes } from './contracts/raw-routes.port';

/** Import this from a module that owns routes outside Nest. */
@Module({
  providers: [{ provide: RAW_ROUTES, useFactory: (): RawRoutes[] => [] }],
  exports: [RAW_ROUTES],
})
export class RawRoutesModule {}
