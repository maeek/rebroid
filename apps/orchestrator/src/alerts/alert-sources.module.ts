import { Module } from '@nestjs/common';
import {
  ALERT_SOURCES,
  type AlertSource,
} from './contracts/alert-sources.port';

/** The list of what is watched. Owning modules import this to add their sources. */
@Module({
  providers: [{ provide: ALERT_SOURCES, useFactory: (): AlertSource[] => [] }],
  exports: [ALERT_SOURCES],
})
export class AlertSourcesModule {}
