import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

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
  async diagnostics() {
    return this.diagnosticReads.read(false);
  }

  @Get('diagnostics/summary')
  async diagnosticsSummary() {
    return this.diagnosticReads.read(true);
  }
}
