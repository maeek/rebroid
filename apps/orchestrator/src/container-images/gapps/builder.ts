import type { SupportedGappsAndroidVersion } from '@rebroid/core/android/redroid-runtime';
import type { GappsStep } from '@rebroid/core/contracts/container-images';
import type { GappsBuildOperations } from './operations';

export interface BuildStep extends GappsStep {
  run: (
    build: Omit<GappsBuildOperations, 'cleanup' | 'result'>,
  ) => Promise<void>;
}

interface GappsPlan {
  sourceName: string;
  sourceRepository: string;
  sourceBranch: string;
  sourceLink: string;
  components?: string;
  steps: BuildStep[];
}

export interface GappsBuilder {
  id: string;
  versions: readonly SupportedGappsAndroidVersion[];
  plan(version: SupportedGappsAndroidVersion): GappsPlan;
}

export const pullBase: BuildStep = {
  id: 'pulling_base',
  label: 'Pull ReDroid base',
  run: (build) => build.pullBase(),
};
export const validatePayload: BuildStep = {
  id: 'validating_payload',
  label: 'Validate Google packages',
  run: (build) => build.validatePayload(),
};
export const patchImage: BuildStep = {
  id: 'building_image',
  label: 'Patch image',
  run: (build) => build.patchImage(),
};
export const validateImage: BuildStep = {
  id: 'validating_image',
  label: 'Validate image metadata',
  run: (build) => build.validateImage(),
};
