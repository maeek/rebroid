import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowserEventsModule } from '../browser-events/browser-events.module';
import { JOB_LOG } from './contracts/job-log.port';
import { JobLogService } from './job-log.service';
import { JobsController } from './jobs.controller';
import { JobRow } from './persistence/job.entity';
import { JobsRepository } from './persistence/jobs.repository';

/** The history of background work. Import it from a module that has some, and tell `JOB_LOG`. */
@Module({
  imports: [BrowserEventsModule, TypeOrmModule.forFeature([JobRow])],
  controllers: [JobsController],
  providers: [
    JobsRepository,
    JobLogService,
    { provide: JOB_LOG, useExisting: JobLogService },
  ],
  exports: [JOB_LOG],
})
export class JobLogModule {}
