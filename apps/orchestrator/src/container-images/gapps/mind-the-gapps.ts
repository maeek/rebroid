import type { SupportedGappsAndroidVersion } from '@rebroid/core/android/redroid-runtime';
import {
  patchImage,
  pullBase,
  validateImage,
  validatePayload,
  type GappsBuilder,
} from './builder';

const branches: Partial<Record<SupportedGappsAndroidVersion, string>> = {
  '13': 'tau',
  '14': 'upsilon',
  '15': 'vic',
};
const repository = 'https://gitlab.com/MindTheGapps/vendor_gapps';

export const mindTheGapps: GappsBuilder = {
  id: 'mind-the-gapps-v1',
  versions: ['13', '14', '15'],
  plan(version) {
    const sourceBranch = branches[version];
    if (!sourceBranch) throw new Error('Unsupported MindTheGapps version');
    const legacyProvider = version === '15';
    return {
      sourceName: 'MindTheGapps',
      sourceRepository: repository + '.git',
      sourceLink: repository + '/-/tree/' + sourceBranch,
      sourceBranch,
      steps: [
        pullBase,
        {
          id: 'resolving_sources',
          label: 'Resolve source revision',
          run: (build) => build.resolveMindTheGapps(sourceBranch),
        },
        {
          id: 'building_gapps',
          label: 'Build MindTheGapps package',
          cacheable: true,
          run: (build) =>
            build.obtainPackage(
              legacyProvider ? 'mindthegapps-gsf' : 'mindthegapps',
              legacyProvider ? '-gsf-compat-v1' : '',
            ),
        },
        validatePayload,
        patchImage,
        validateImage,
      ],
    };
  },
};
