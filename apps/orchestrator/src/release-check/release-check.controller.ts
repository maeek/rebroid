import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { type ReleaseCheck } from '@rebroid/core/contracts/release-check';
import { ReleaseCheckService } from './release-check.service';

@Controller('platform/release-check')
export class ReleaseCheckController {
  constructor(private readonly releases: ReleaseCheckService) {}

  @Get()
  read(): ReleaseCheck {
    return this.releases.state();
  }

  /**
   * Ask GitHub now for the newest release of Rebroid. Nothing is downloaded or
   * updated.
   */
  @Post()
  @HttpCode(200)
  check(): Promise<ReleaseCheck> {
    return this.releases.check();
  }
}
