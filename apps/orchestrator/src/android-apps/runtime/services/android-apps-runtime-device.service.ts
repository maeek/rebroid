import { Injectable } from '@nestjs/common';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsSidecarAdbService } from '../../viewer/services/android-apps-sidecar-adb.service';

@Injectable()
export class AndroidAppsRuntimeDeviceService {
  constructor(
    private readonly sidecarAdb: AndroidAppsSidecarAdbService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
  ) {}

  async screenshot(id: string) {
    const app = await this.reconciler.requireRunningById(id);
    return this.sidecarAdb.screenshot(app);
  }
}
