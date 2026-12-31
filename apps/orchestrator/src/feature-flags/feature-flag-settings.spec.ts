import { describe, it, expect } from 'vitest';
import { featureFlagSettingsCodec } from './feature-flag-settings';

describe('featureFlagSettingsCodec', () => {
  it('starts runtime features at their defaults, with Docker and Android on', () => {
    expect(featureFlagSettingsCodec().defaults()).toEqual({
      revision: 0,
      shutdowns: {},
      values: expect.objectContaining({
        'feature.docker': true,
        'feature.android': true,
        'feature.ocr': true,
        'feature.workflows': true,
        'feature.ai': false,
        'feature.virtual-machines': false,
      }) as unknown,
    });
  });

  it('keeps stored runtime values and drops unknown or malformed entries', () => {
    const codec = featureFlagSettingsCodec();
    const defaults = codec.defaults();
    const normalized = codec.normalize(
      {
        revision: 4,
        values: { 'feature.ocr': false, 'feature.ai': 'yes', unknown: true },
        shutdowns: {
          'feature.android': { revision: 4, status: 'failed', errorCode: 'x' },
          'feature.unknown': { revision: 4, status: 'pending' },
          'feature.ocr': { revision: 'no', status: 'pending' },
        },
      },
      defaults,
    );
    expect(normalized.revision).toBe(4);
    expect(normalized.values['feature.ocr']).toBe(false);
    expect(normalized.values['feature.ai']).toBe(defaults.values['feature.ai']);
    expect(normalized.values).not.toHaveProperty('unknown');
    expect(normalized.shutdowns).toEqual({
      'feature.android': { revision: 4, status: 'failed', errorCode: 'x' },
    });
  });

  it('falls back to defaults for a malformed section', () => {
    const codec = featureFlagSettingsCodec();
    const defaults = codec.defaults();
    expect(codec.normalize([], defaults)).toEqual(defaults);
    expect(codec.normalize({ revision: -2 }, defaults).revision).toBe(0);
    expect(codec.normalize({ revision: 1.5 }, defaults).revision).toBe(0);
  });

  it('turns new flags on for settings stored before them, so upgrades keep their behaviour', () => {
    const codec = featureFlagSettingsCodec();
    expect(
      codec.normalize(
        { revision: 3, values: { 'feature.image-builder': true } },
        codec.defaults(),
      ).values,
    ).toMatchObject({ 'feature.docker': true, 'feature.android': true });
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
