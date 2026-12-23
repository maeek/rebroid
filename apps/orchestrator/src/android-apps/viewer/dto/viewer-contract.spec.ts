import {
  displaySessionSchema,
  recordViewerActivitySchema,
  sendViewerControlSchema,
} from '@rebroid/core/contracts/android-runtime';
import type { DisplaySidecarApiSchemas } from '@rebroid/display-sidecar-contracts';
import type { z } from 'zod';
import { validateRequest } from '../../../common/testing/validate-request';

const refusal = (fields: string[]) => ({ status: 400, response: { fields } });

describe('requests about the viewer of a running device', () => {
  it('refuses a runtime key that is not a hash', async () => {
    const activity = { ownerUserId: 'user-1', runtimeKey: 'a'.repeat(64) };
    await expect(
      validateRequest(recordViewerActivitySchema, activity),
    ).resolves.toEqual(activity);
    await expect(
      validateRequest(recordViewerActivitySchema, {
        ...activity,
        runtimeKey: 'container-1',
      }),
    ).rejects.toMatchObject(refusal(['runtimeKey']));
  });

  it('refuses a command it does not know', async () => {
    await expect(
      validateRequest(sendViewerControlSchema, { command: 'reboot' }),
    ).rejects.toMatchObject(refusal(['command']));
  });
});

it("reads the display sidecar's session as the contract describes it", () => {
  const at = '2026-12-01T10:00:00.000Z';
  const paths = {
    streamPath: '/rebroid/display/stream?sessionId=session-1',
    viewerPath: '/viewer/display?sessionId=session-1',
    webrtcOfferPath: '/rebroid/display/public/sessions/session-1/webrtc/offer',
  };
  const surface: DisplaySidecarApiSchemas['DisplaySurfaceDto'] = {
    id: 'virtual-1',
    sessionId: 'session-1',
    kind: 'virtual',
    name: 'Virtual display',
    status: 'active',
    createdAt: at,
    lastActivityAt: at,
    displayId: 2,
    newDisplay: { width: 1280, height: 720, dpi: 160 },
    ...paths,
  };
  const session: DisplaySidecarApiSchemas['DisplaySessionDto'] = {
    id: 'session-1',
    appId: 'app-1',
    surfaceId: 'virtual-1',
    surfaceKind: 'virtual',
    displayName: 'Virtual display',
    displayId: 2,
    newDisplay: { width: 1280, height: 720, dpi: 160 },
    status: 'active',
    createdAt: at,
    lastActivityAt: at,
    expiresAt: at,
    maxExpiresAt: at,
    capabilities: ['video', 'control'],
    surface,
    surfaces: [surface],
    ...paths,
  };
  // Fails to compile when the sidecar's session no longer fits the contract.
  const sent: z.input<typeof displaySessionSchema> = session;
  expect(displaySessionSchema.parse(sent)).toEqual(session);
});
