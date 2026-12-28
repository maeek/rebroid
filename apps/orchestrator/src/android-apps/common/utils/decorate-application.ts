import type { AndroidApplication } from '../../android-application.entity';
import { deriveNetworkPolicyResult } from './android-apps-network-policy-result.utils';
import { deriveStatusDetail } from './android-apps-status-detail.utils';
import { parseImagePullProgress } from './android-apps-status.utils';

/** Fills in what an answer shows of a device and the database does not store. */
export const decorateApplication = (app: AndroidApplication) => {
  app.imagePullProgress = parseImagePullProgress(
    app.statusMessage,
    app.lifecycleStage,
  );
  app.networkPolicyResult = deriveNetworkPolicyResult(app);
  app.statusDetail = deriveStatusDetail(app);
  return app;
};
