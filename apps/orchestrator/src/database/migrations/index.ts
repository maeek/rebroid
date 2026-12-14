import { InitializeSqliteSchema1800000009000 } from './1800000009000-initialize-sqlite-schema';
import { AddBackupJobs1800000010000 } from './1800000010000-add-backup-jobs';
import { AddEgressGateways1800000011000 } from './1800000011000-add-egress-gateways';
import { AddDockerVolumeSizes1800000012000 } from './1800000012000-add-docker-volume-sizes';
import { AddBackupJobNotRestartedDevices1800000013000 } from './1800000013000-add-backup-job-not-restarted-devices';
import { AddGappsWorkflow1800000014000 } from './1800000014000-add-gapps-workflow';
import { AddEgressGatewayKeepAttached1800000015000 } from './1800000015000-add-egress-gateway-keep-attached';
import { AddAutomationRunDraft1800000016000 } from './1800000016000-add-automation-run-draft';
import { IndexAdHocStepRuns1800000017000 } from './1800000017000-index-ad-hoc-step-runs';

/**
 * Every orchestrator migration in the order it runs. Released migrations never change:
 * each schema change adds a new class at the end.
 */
export const orchestratorMigrations = [
  InitializeSqliteSchema1800000009000,
  AddBackupJobs1800000010000,
  AddEgressGateways1800000011000,
  AddDockerVolumeSizes1800000012000,
  AddBackupJobNotRestartedDevices1800000013000,
  AddGappsWorkflow1800000014000,
  AddEgressGatewayKeepAttached1800000015000,
  AddAutomationRunDraft1800000016000,
  IndexAdHocStepRuns1800000017000,
];

/** The names TypeORM records in the `migrations` table for this release. */
export const knownOrchestratorMigrationNames = () =>
  orchestratorMigrations.map((migration) => new migration().name);
