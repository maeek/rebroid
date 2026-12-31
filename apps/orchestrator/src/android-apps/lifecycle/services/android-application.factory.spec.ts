import { it, expect } from 'vitest';
import { AndroidApplicationFactory } from './android-application.factory';

it('gives a new device the WebRTC viewer transport', () => {
  const factory = new AndroidApplicationFactory(
    { adbPort: 5555 } as never,
    { resourcePrefix: 'rebroid' } as never,
  );
  const fields = factory.initialFields(
    { name: 'Phone' },
    { defaultInactivityTimeoutSeconds: 900 } as never,
    'redroid/redroid:14.0.0-latest',
    'generic',
  );
  expect(fields).toMatchObject({
    scrcpyTransport: 'webrtc',
    inactivityTimeoutSeconds: 900,
  });
});
