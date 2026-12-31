import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  type JobDetails,
  type Jobs,
  type JobsQuery,
  jobsQuerySchema,
} from '@rebroid/core/contracts/jobs';
import { JobLogService } from './job-log.service';

/** For administrators, which web checks. */
@Controller('platform/jobs')
export class JobsController {
  constructor(private readonly jobs: JobLogService) {}

  @Get()
  list(@Query({ schema: jobsQuerySchema }) query: JobsQuery): Promise<Jobs> {
    return this.jobs.list(query.before);
  }

  @Get(':id')
  read(@Param('id', ParseUUIDPipe) id: string): Promise<JobDetails> {
    return this.jobs.read(id);
  }
}
