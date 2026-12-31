import { Module } from '@nestjs/common';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { SettingsModule } from '../settings/settings.module';
import { STREAM_RELAY } from './contracts/stream-relay.port';
import { StreamRelayHealthContribution } from './stream-relay-health.contribution';
import { StreamRelayService } from './stream-relay.service';

/** The client of the optional stream relay, for every kind of machine whose screen it carries. */
@Module({
  imports: [HealthContributionsModule, SettingsModule],
  providers: [
    StreamRelayService,
    { provide: STREAM_RELAY, useExisting: StreamRelayService },
    StreamRelayHealthContribution,
  ],
  exports: [STREAM_RELAY],
})
export class StreamRelayModule {}
