import { orchestratorDiagnosticsSchema } from '@rebroid/core/contracts/diagnostics';
import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    private readonly diagnosticReads: OrchestratorDiagnosticsService,
    private readonly config: ConfigService,
  ) {}

  @Get('health/live')
  live() {
    return {
      ok: true,
      service: 'rebroid-orchestrator',
      version: this.config.get<string>('app.rebroidVersion') ?? 'dev',
    };
  }

  @Get('health/ready')
  ready() {
    return this.diagnosticReads.ready();
  }

  @Get('diagnostics')
  @ApiOkResponse({ standardSchema: orchestratorDiagnosticsSchema })
  async diagnostics() {
    return this.diagnosticReads.read(false);
  }

  @Get('diagnostics/summary')
  @ApiOkResponse({ standardSchema: orchestratorDiagnosticsSchema })
  async diagnosticsSummary() {
    return this.diagnosticReads.read(true);
  }
}
