import { Injectable } from '@nestjs/common';
import { AndroidApplication } from '../../android-application.entity';
import { parseImagePullProgress } from '../utils/android-apps-status.utils';
import { deriveNetworkPolicyResult } from '../utils/android-apps-network-policy-result.utils';
import { deriveStatusDetail } from '../utils/android-apps-status-detail.utils';
import {
  containerExitedMessage,
  stoppedStatusMessage,
} from '../utils/android-apps-status-message.utils';

@Injectable()
export class AndroidAppsStatusService {
  decorateApplication(app: AndroidApplication) {
    app.imagePullProgress = parseImagePullProgress(
      app.statusMessage,
      app.lifecycleStage,
    );
    app.networkPolicyResult = deriveNetworkPolicyResult(app);
    app.statusDetail = deriveStatusDetail(app);
    return app;
  }

  stoppedStatusMessage(app: AndroidApplication) {
    return stoppedStatusMessage(app);
  }

  containerExitedMessage(
    app: AndroidApplication,
    runtimeState: import('../../../device-runtime/contracts/device-runtime-observation.port').DeviceRuntimeState,
  ) {
    return containerExitedMessage(app, runtimeState);
  }
}
