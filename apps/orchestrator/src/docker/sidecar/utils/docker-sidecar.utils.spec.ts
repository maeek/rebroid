import { shouldIgnoreBuildContextEntry } from './docker-sidecar.utils';

describe('docker utility helpers', () => {
  it('ignores known sidecar build context entries', () => {
    expect(shouldIgnoreBuildContextEntry('.git')).toBe(true);
    expect(shouldIgnoreBuildContextEntry('node_modules')).toBe(true);
    expect(shouldIgnoreBuildContextEntry('src')).toBe(false);
  });
});
