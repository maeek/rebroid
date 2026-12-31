import { describe, it, expect } from 'vitest';
import { featureFlagSettingsCodec } from './feature-flag-settings';

describe('featureFlagSettingsCodec', () => {
  it('falls back to defaults for a malformed section', () => {
    const codec = featureFlagSettingsCodec();
    const defaults = codec.defaults();
    expect(codec.normalize([], defaults)).toEqual(defaults);
    expect(codec.normalize({ revision: -2 }, defaults).revision).toBe(0);
    expect(codec.normalize({ revision: 1.5 }, defaults).revision).toBe(0);
  });

  it('keeps every value of an earlier release, and leaves what was added since off', () => {
    const codec = featureFlagSettingsCodec();
    // No value is its default, except of External devices and Containers, which need Android and Docker.
    const stored = {
      revision: 12,
      values: {
        'feature.docker': false,
        'feature.android': false,
        'feature.ocr': false,
        'feature.firewall': false,
        'feature.egress-gateways': false,
        'feature.image-builder': false,
        'feature.display-virtual': true,
        'feature.ai': true,
        'feature.workflows': false,
        'feature.resource-quota': false,
        'feature.external-devices': false,
        'feature.display-webrtc': false,
        'feature.virtual-machines': true,
        'feature.container-workspaces': false,
        'feature.remote-desktops': false,
      },
      shutdowns: { 'feature.android': { revision: 12, status: 'applied' } },
    };
    expect(codec.normalize(stored, codec.defaults())).toEqual({
      ...stored,
      values: { ...stored.values, 'feature.mcp': false },
    });
  });

  it('starts a feature added after the stored settings off when a stored dependency is off', () => {
    const codec = featureFlagSettingsCodec();
    const defaults = codec.defaults();
    expect(defaults.values['feature.egress-gateways']).toBe(true);
    expect(
      codec.normalize(
        { revision: 3, values: { 'feature.firewall': false } },
        defaults,
      ).values,
    ).toMatchObject({
      'feature.firewall': false,
      'feature.egress-gateways': false,
    });
    expect(
      codec.normalize(
        { revision: 3, values: { 'feature.firewall': true } },
        defaults,
      ).values['feature.egress-gateways'],
    ).toBe(true);
    expect(
      codec.normalize(
        { revision: 3, values: { 'feature.docker': false } },
        defaults,
      ).values['feature.android'],
    ).toBe(false);
  });
});
