import {
  patchImage,
  pullBase,
  validateImage,
  validatePayload,
  type GappsBuilder,
} from './builder';

const repository = 'https://gitlab.com/android-generic/vendor_gapps';
const revision = '3cabab37ce0f9d34065e6cf549c72b188a0c3018';
// Deterministic output of apps/gapps-patcher/android16.py, checked even on cache hits.
const sha256 =
  'deed618744e094e6180263f6d33f920fa012750c775d52c272a683c719d3c5b9';
const components = 'Play services 25.08.34 · Play Store 45.3.21 · Framework 16';

export const androidGeneric: GappsBuilder = {
  id: 'android-generic-v1',
  versions: ['16'],
  plan: () => ({
    sourceName: 'Android-Generic',
    sourceRepository: repository + '.git',
    sourceBranch: 'dev/baklava',
    sourceLink: repository + '/-/tree/' + revision,
    components,
    steps: [
      {
        id: 'assembling_package',
        label: 'Assemble pinned x86-64 packages',
        cacheable: true,
        async run(build) {
          await build.useRevision(revision);
          await build.obtainPackage('android-generic', '-android-generic-v1');
        },
      },
      {
        id: 'verifying_package',
        label: 'Verify package SHA-256',
        run: (build) => build.verifyPackage(sha256, components),
      },
      validatePayload,
      pullBase,
      patchImage,
      validateImage,
    ],
  }),
};
