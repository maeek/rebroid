import { describe, it, expect } from 'vitest';
import {
  dockerfileWithRequiredLabels,
  requiredRuntimeImageLabels,
} from './container-image-dockerfile-labels';

const labels = requiredRuntimeImageLabels({
  runtimeKind: 'redroid',
  androidVersion: '14',
  architecture: 'amd64',
  gmsMode: 'microg',
  signatureSpoofing: 'external_required',
});

describe('container image Dockerfile labels', () => {
  it('rejects contradictory required labels', () => {
    expect(() =>
      dockerfileWithRequiredLabels(
        'FROM redroid/redroid:14\nLABEL com.rebroid.runtime.kind="generic"',
        labels,
      ),
    ).toThrow(/runtime\.kind/);
  });
});
