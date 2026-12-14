import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { RUNTIME_LOG_LEVEL } from './contracts/runtime-log-level.port';
import { LogLevelController } from './controllers/log-level.controller';
import { LogLevelService } from './services/log-level.service';

@Module({
  imports: [SettingsModule],
  controllers: [LogLevelController],
  providers: [
    LogLevelService,
    { provide: RUNTIME_LOG_LEVEL, useExisting: LogLevelService },
  ],
  exports: [RUNTIME_LOG_LEVEL],
})
export class LoggingModule {}
