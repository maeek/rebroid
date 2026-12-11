import type { ViewerTargetStatus } from '../../../device-runtime/contracts/viewer-target-status';
import type { AdbTargetPreparation } from '../../../display-sidecar-adb/contracts/adb-target-preparation.port';
import type { AndroidApplication } from '../../android-application.entity';
import { runtimeIdentityKey } from '../../persistence/android-runtime-identity';

export class ViewerRuntimeChangedError extends Error {
  constructor() {
    super(
      'Application runtime or network policy changed during viewer preparation.',
    );
  }
}

export type ViewerRuntime = AndroidApplication & {
  containerStartedAt?: string;
};

export type ObservedAdbTarget = {
  adbHost: string;
  containerStartedAt: string | null;
};

export type ProvisionedAdbTarget = ObservedAdbTarget & {
  purpose: AdbTargetPreparation;
  sidecarGeneration: number;
  target: ViewerTargetStatus;
};

/** A provisioned ADB target, remembered briefly for the first viewer. */
export type ProvisionedAdbReadiness = ProvisionedAdbTarget & {
  runtime: string;
  expiresAt: number;
};

/** The runtime identity and policy revision a prepared target is valid for. */
export const readinessFingerprint = (app: AndroidApplication) =>
  JSON.stringify([runtimeIdentityKey(app), app.networkPolicyRevision]);
