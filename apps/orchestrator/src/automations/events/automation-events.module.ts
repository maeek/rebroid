import { Module } from '@nestjs/common';
import { BrowserEventsModule } from '../../browser-events/browser-events.module';
import { AutomationsPersistenceModule } from '../persistence/automations-persistence.module';
import { AutomationRunEventBus } from './automation-run-event-bus.service';

@Module({
  imports: [AutomationsPersistenceModule, BrowserEventsModule],
  providers: [AutomationRunEventBus],
  exports: [AutomationRunEventBus],
})
export class AutomationEventsModule {}
