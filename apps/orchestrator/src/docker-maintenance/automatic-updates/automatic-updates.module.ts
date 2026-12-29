import { Module } from '@nestjs/common';
import { AlertSourcesModule } from '../../alerts/alert-sources.module';
import { DockerModule } from '../../docker/docker.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { ScheduledTaskActionsModule } from '../../scheduled-tasks/scheduled-task-actions.module';
import { DockerMaintenanceContainersModule } from '../containers/docker-maintenance-containers.module';
import { DockerMaintenanceWorkflowsModule } from '../workflows/docker-maintenance-workflows.module';
import { AutomaticUpdateAlertsSource } from './automatic-update-alerts.source';
import { AutomaticUpdateSettingsModule } from './automatic-update-settings.module';
import { AutomaticUpdatesScheduledTaskAction } from './automatic-updates-scheduled-task-action';
import { AutomaticUpdatesService } from './automatic-updates.service';

/** Updates the chosen containers. The scheduled task and the alerts register themselves. */
@Module({
  imports: [
    AlertSourcesModule,
    AutomaticUpdateSettingsModule,
    DockerMaintenanceContainersModule,
    DockerMaintenanceWorkflowsModule,
    DockerModule,
    FeatureFlagsModule,
    ScheduledTaskActionsModule,
  ],
  providers: [
    AutomaticUpdatesService,
    AutomaticUpdatesScheduledTaskAction,
    AutomaticUpdateAlertsSource,
  ],
})
export class AutomaticUpdatesModule {}
