import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import {
  APK_CATALOG,
  type ApkCatalogPort,
} from '../contracts/apk-catalog.port';

const cleanOrphanedApkFilesAction = 'clean_orphaned_apk_files';

@Injectable()
export class ApkScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(APK_CATALOG) apks: ApkCatalogPort,
  ) {
    registry.register({
      type: cleanOrphanedApkFilesAction,
      label: 'Clean orphaned APK files',
      description:
        'Remove incomplete transfers and APK files without upload records.',
      capability: 'feature.android',
      run: () => apks.cleanupOrphanedFiles(),
      predefined: [
        {
          key: 'clean-orphaned-apk-files',
          name: 'Clean orphaned APK files',
          enabled: true,
          cronExpression: '0 2 * * *',
          payload: null,
        },
      ],
    });
  }
}
