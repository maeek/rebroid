import { featureFlagSettingsCodec } from './feature-flag-settings';

describe('featureFlagSettingsCodec', () => {
  it('starts optional runtime features disabled when their deployment support is absent', () => {
    expect(featureFlagSettingsCodec(() => undefined).defaults()).toEqual({
      revision: 0,
      values: expect.objectContaining({
        'feature.ocr': false,
        'feature.firewall': false,
        'feature.workflows': true,
        'feature.ai': false,
      }) as unknown,
    });
  });

  it('keeps stored runtime values and drops unknown or malformed entries', () => {
    const codec = featureFlagSettingsCodec(() => 'configured');
    const defaults = codec.defaults();
    const normalized = codec.normalize(
      {
        revision: 4,
        values: { 'feature.ocr': false, 'feature.ai': 'yes', unknown: true },
      },
      defaults,
    );
    expect(normalized.revision).toBe(4);
    expect(normalized.values['feature.ocr']).toBe(false);
    expect(normalized.values['feature.ai']).toBe(defaults.values['feature.ai']);
    expect(normalized.values).not.toHaveProperty('unknown');
  });

  it('falls back to defaults for a malformed section', () => {
    const codec = featureFlagSettingsCodec(() => undefined);
    const defaults = codec.defaults();
    expect(codec.normalize([], defaults)).toEqual(defaults);
    expect(codec.normalize({ revision: -2 }, defaults).revision).toBe(0);
    expect(codec.normalize({ revision: 1.5 }, defaults).revision).toBe(0);
  });
});
