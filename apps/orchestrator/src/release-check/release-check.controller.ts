import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  releaseCheckSchema,
  type ReleaseCheck,
} from '@rebroid/core/contracts/release-check';
import { ReleaseCheckService } from './release-check.service';

@ApiTags('platform-release')
@Controller('platform/release-check')
export class ReleaseCheckController {
  constructor(private readonly releases: ReleaseCheckService) {}

  @Get()
  @ApiOperation({
    summary: 'Read what the last check for a newer release of Rebroid found.',
  })
  @ApiOkResponse({ standardSchema: releaseCheckSchema })
  read(): ReleaseCheck {
    return this.releases.state();
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Ask GitHub now for the newest release of Rebroid. Nothing is downloaded or updated.',
  })
  @ApiOkResponse({ standardSchema: releaseCheckSchema })
  check(): Promise<ReleaseCheck> {
    return this.releases.check();
  }
}
