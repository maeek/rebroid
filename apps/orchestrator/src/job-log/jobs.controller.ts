import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type JobDetails,
  jobDetailsSchema,
  type Jobs,
  type JobsQuery,
  jobsQuerySchema,
  jobsSchema,
} from '@rebroid/core/contracts/jobs';
import { JobLogService } from './job-log.service';

/** For administrators, which web checks. */
@ApiTags('platform-jobs')
@Controller('platform/jobs')
export class JobsController {
  constructor(private readonly jobs: JobLogService) {}

  @Get()
  @ApiOperation({
    summary: 'What goes on in the background, and what ended lately.',
  })
  @ApiOkResponse({ standardSchema: jobsSchema })
  list(@Query({ schema: jobsQuerySchema }) query: JobsQuery): Promise<Jobs> {
    return this.jobs.list(query.before);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One job with what it said while it went on.' })
  @ApiOkResponse({ standardSchema: jobDetailsSchema })
  read(@Param('id', ParseUUIDPipe) id: string): Promise<JobDetails> {
    return this.jobs.read(id);
  }
}
