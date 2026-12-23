import { OperationDeadline } from '../../../common/operation-deadline';
import { DockerSidecarApiService } from './docker-sidecar-api.service';

const session = {
  id: 'session-1',
  appId: 'app-1',
  surfaceId: 'main',
  surfaceKind: 'main' as const,
  displayName: 'Main display',
  status: 'active' as const,
  createdAt: '2026-07-21T00:00:00.000Z',
  lastActivityAt: '2026-07-21T00:00:01.000Z',
  expiresAt: '2026-07-21T00:15:00.000Z',
  maxExpiresAt: '2026-07-21T01:00:00.000Z',
  capabilities: ['video'],
  surface: {},
  surfaces: [],
  streamPath: '/stream',
  viewerPath: '/viewer',
  webrtcOfferPath: '/offer',
};

describe('DockerSidecarApiService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  const service = ({ engineInstalled = true, androidEnabled = true } = {}) =>
    new DockerSidecarApiService(
      {
        get: jest.fn((key: string) =>
          key === 'app.sharedSecret' ? 'internal-secret' : undefined,
        ),
        getOrThrow: jest.fn(() => 'http://display.test/'),
      } as never,
      { errorMessage: (error: unknown) => String(error) } as never,
      {
        getManifest: jest.fn(() => ({
          revision: 4,
          features: [
            {
              key: 'feature.display-virtual',
              owner: 'display',
              enabled: true,
              supported: true,
            },
            {
              key: 'feature.display-webrtc',
              owner: 'display',
              enabled: false,
              supported: true,
            },
            {
              key: 'feature.workflows',
              owner: 'automations',
              enabled: true,
              supported: true,
            },
          ],
        })),
        markSynchronization: jest.fn(),
        isInstalled: () => engineInstalled,
        isEnabled: () => androidEnabled,
      } as never,
    );

  it('keeps why the sidecar could not be reached, which decides whether a revocation is done', async () => {
    const refused = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect ECONNREFUSED'), {
        syscall: 'connect',
      }),
    });
    global.fetch = jest.fn().mockRejectedValue(refused);
    await expect(service().revokeDisplaySessions(['a'])).rejects.toMatchObject({
      rejection: 'conflict',
      cause: refused,
    });
  });

  it('authenticates requests and validates generated response shapes', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        Response.json({ items: [{ ...session, ownerUserId: 'owner-1' }] }),
      );
    global.fetch = fetchMock;

    await expect(service().listDisplaySessions()).resolves.toEqual([
      expect.objectContaining({
        id: 'session-1',
        applicationId: 'app-1',
        ownerUserId: 'owner-1',
      }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://display.test/rebroid/display/sessions/inventory',
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    const headers = new Headers(fetchMock.mock.calls[0][1].headers);
    expect(headers.get('x-rebroid-sidecar-secret')).toBe('internal-secret');
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.has('content-type')).toBe(false);
  });

  it('posts owner-scoped revocation and validates the acknowledgement', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(Response.json({ released: 2 }))
      .mockResolvedValueOnce(Response.json({ released: 'two' }));
    global.fetch = fetchMock;

    await expect(service().revokeDisplaySessions(['owner-1'])).resolves.toEqual(
      { released: 2 },
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://display.test/rebroid/display/sessions/revoke',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ ownerUserIds: ['owner-1'] }),
      }),
    );
    const headers = new Headers(fetchMock.mock.calls[0][1].headers);
    expect(headers.get('x-rebroid-sidecar-secret')).toBe('internal-secret');
    expect(headers.get('content-type')).toBe('application/json');
    await expect(
      service().revokeDisplaySessions(['owner-1']),
    ).rejects.toMatchObject({
      rejection: 'upstream_invalid',
      code: 'display_sidecar_invalid_response',
    });
  });

  it('accepts the public projection returned when a single session is released', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(Response.json({ ...session, status: 'released' }));

    await expect(
      service().releaseDisplaySession(session.id),
    ).resolves.toMatchObject({
      id: session.id,
      applicationId: session.appId,
      status: 'released',
    });
  });

  it('rejects malformed and non-success responses', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{}] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));
    const client = service();

    await expect(client.listDisplaySessions()).rejects.toMatchObject({
      rejection: 'upstream_invalid',
      code: 'display_sidecar_invalid_response',
    });
    await expect(client.listDisplaySessions()).rejects.toMatchObject({
      rejection: 'upstream_invalid',
      code: 'display_sidecar_unavailable',
    });
  });

  it('synchronizes only display-owned features and the revision', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ revision: 4, features: [] }), {
        status: 200,
      }),
    );
    global.fetch = fetchMock;

    await service().synchronizeFeatures();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      revision: 4,
      features: [
        { key: 'feature.display-virtual', effective: true },
        { key: 'feature.display-webrtc', effective: false },
      ],
    });
  });

  it('reconciles features with a reachable sidecar', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ revision: 4, features: [] }));
    global.fetch = fetchMock;
    const api = service();
    const features = (
      api as unknown as {
        features: { markSynchronization: jest.Mock };
      }
    ).features;

    await api.reconcileFeatures();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://display.test/rebroid/display/health',
      'http://display.test/rebroid/display/features',
    ]);
    expect(features.markSynchronization).toHaveBeenCalledTimes(1);
    expect(features.markSynchronization).toHaveBeenCalledWith(
      ['feature.display-virtual', 'feature.display-webrtc'],
      4,
      'applied',
    );
  });

  it('pushes changed features once, not again for its own report', async () => {
    const fetchMock = jest
      .fn()
      .mockImplementation(async () => Response.json({ revision: 4 }));
    global.fetch = fetchMock;
    const api = service();
    let announce = () => {};
    const { features } = api as unknown as {
      features: { markSynchronization: jest.Mock; subscribe: unknown };
    };
    features.subscribe = (listener: () => void) => {
      announce = listener;
      return () => {};
    };
    features.markSynchronization.mockImplementation(() => announce());
    api.onModuleInit();

    announce();
    await new Promise(setImmediate);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    announce();
    await new Promise(setImmediate);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not look for a sidecar while the deployment has no engine', async () => {
    global.fetch = jest.fn();
    await service({ engineInstalled: false }).reconcileFeatures();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not look for a sidecar while Android is off', async () => {
    global.fetch = jest.fn();
    await service({ androidEnabled: false }).reconcileFeatures();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('pushes once when Android is turned on, and nothing while it is off', async () => {
    const fetchMock = jest
      .fn()
      .mockImplementation(async () => Response.json({ revision: 4 }));
    global.fetch = fetchMock;
    const api = service();
    let announce = () => {};
    let androidEnabled = false;
    const { features } = api as unknown as {
      features: {
        markSynchronization: jest.Mock;
        subscribe: unknown;
        isEnabled: unknown;
      };
    };
    features.subscribe = (listener: () => void) => {
      announce = listener;
      return () => {};
    };
    features.isEnabled = (key: string) =>
      key === 'feature.android' && androidEnabled;
    features.markSynchronization.mockImplementation(() => announce());
    api.onModuleInit();

    announce();
    await new Promise(setImmediate);
    expect(fetchMock).not.toHaveBeenCalled();

    androidEnabled = true;
    announce();
    await new Promise(setImmediate);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://display.test/rebroid/display/features',
    ]);
  });

  it('still lists and revokes sessions while Android is off', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(Response.json({ items: [session] }))
      .mockResolvedValueOnce(Response.json({ released: 1 }));
    const api = service({ androidEnabled: false });

    await expect(api.listDisplaySessions()).resolves.toHaveLength(1);
    await expect(api.revokeDisplaySessions(['owner-1'])).resolves.toEqual({
      released: 1,
    });
  });

  it('leaves features pending while the sidecar is unreachable', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new TypeError('fetch'));
    global.fetch = fetchMock;
    const api = service();
    const features = (
      api as unknown as {
        features: { markSynchronization: jest.Mock };
      }
    ).features;

    await api.reconcileFeatures();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(features.markSynchronization).not.toHaveBeenCalled();
  });

  it.each(['health', 'features'])(
    'bounds the %s readiness request by the caller deadline',
    async (phase) => {
      jest.useFakeTimers();
      try {
        jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
          const controller = new AbortController();
          setTimeout(() => controller.abort(new Error('timeout')), ms);
          return controller.signal;
        });
        const fetchMock = jest.fn(
          (_url: unknown, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener(
                'abort',
                () => reject(init?.signal?.reason),
                { once: true },
              );
            }),
        );
        if (phase === 'features')
          fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
        global.fetch = fetchMock;
        const pending = service().waitForReady(10_000, {
          deadline: new OperationDeadline(50),
        });
        const rejected = expect(pending).rejects.toThrow('deadline');
        await jest.advanceTimersByTimeAsync(50);
        await rejected;
        expect(fetchMock).toHaveBeenCalledTimes(phase === 'health' ? 1 : 2);
        const [healthUrl, healthInit] = fetchMock.mock.calls[0];
        expect(healthUrl).toBe('http://display.test/rebroid/display/health');
        expect(
          new Headers(healthInit?.headers).has('x-rebroid-sidecar-secret'),
        ).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('propagates cancellation while waiting for health without beginning feature synchronization', async () => {
    const controller = new AbortController();
    global.fetch = jest.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    const pending = service().waitForReady(10_000, {
      signal: controller.signal,
    });
    controller.abort(new Error('startup cancelled'));
    await expect(pending).rejects.toThrow('startup cancelled');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
