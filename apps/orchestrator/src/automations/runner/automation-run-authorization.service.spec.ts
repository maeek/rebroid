import { describe, it, expect, afterEach, vi } from 'vitest';
import { workspaceCallerHeaders } from '@rebroid/core/access/headers';
import { AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER } from '@rebroid/core/automation/ai-run';
import { ConfigService } from '@nestjs/config';
import { AutomationRunAuthorizationService } from './automation-run-authorization.service';

describe('automation authorization transport', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });
  it('uses the internal secret and rejects authorization failures', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 403 }));
    global.fetch = fetch;
    const service = new AutomationRunAuthorizationService(
      new ConfigService({
        app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
      }),
    );
    await expect(
      service.assertAllowed('owner', { spec: { steps: [] } } as never, 'app', {
        operation: 'attach',
      }),
    ).rejects.toThrow('authorization');
    expect(fetch).toHaveBeenCalledWith(
      new URL('http://web:3101/api/internal/automations/authorize'),
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({ 'x-orchestrator-secret': 'secret' }),
      }),
    );
  });

  it.each([
    [
      { uses: 'android.pullFile', permission: 'applications:transfer-files' },
      'The owner of this workflow may not run "android.pullFile" on this machine: the permission applications:transfer-files is missing.',
    ],
    [
      { uses: 'android.pullFile', permission: 'no:such-permission' },
      'Workflow authorization was rejected.',
    ],
    [
      { uses: '<b>x</b>', permission: 'applications:transfer-files' },
      'Workflow authorization was rejected.',
    ],
  ])(
    'keeps the refused step when web names it as %j',
    async (body, message) => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(Response.json(body, { status: 403 }));
      const service = new AutomationRunAuthorizationService(
        new ConfigService({
          app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
        }),
      );
      await expect(
        service.assertAllowed(
          'owner',
          { spec: { steps: [] } } as never,
          'app',
          {
            operation: 'attach',
          },
        ),
      ).rejects.toMatchObject({ message, code: 'authorization_rejected' });
    },
  );

  it('names a device by its id and a virtual machine by its kind and host', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(async () => new Response(null, { status: 204 }));
    global.fetch = fetch;
    const service = new AutomationRunAuthorizationService(
      new ConfigService({
        app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
      }),
    );
    const definition = { spec: { steps: [] } } as never;
    const machine = {
      kind: 'virtual-machine',
      hostId: 'local',
      uuid: 'uuid',
    } as const;
    await service.assertAllowed('owner', definition, 'app', {
      operation: 'attach',
    });
    await service.assertAllowed('owner', definition, machine, {
      operation: 'attach',
      command: 'machine.start',
    });

    const bodies = (fetch.mock.calls as [URL, { body: string }][]).map(
      ([, { body }]) => JSON.parse(body) as object,
    );
    expect(bodies).toEqual([
      {
        ownerUserId: 'owner',
        definition,
        targetDeviceId: 'app',
        operation: 'attach',
      },
      {
        ownerUserId: 'owner',
        definition,
        target: machine,
        operation: 'attach',
        command: 'machine.start',
      },
    ]);
  });

  it('takes the groups of the account, also none, only when web names them', async () => {
    const service = new AutomationRunAuthorizationService(
      new ConfigService({
        app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
      }),
    );
    const groupsFor = async (groups: string | null) => {
      const headers = new Headers({ 'x-rebroid-max-open-apps': 'unlimited' });
      if (groups !== null) headers.set(workspaceCallerHeaders.groups, groups);
      global.fetch = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 204, headers }));
      const grant = await service.assertAllowed(
        'owner',
        { spec: { steps: [] } } as never,
        { kind: 'container-workspace', id: 'workspace' },
        { operation: 'start' },
      );
      return 'groupIds' in grant ? grant.groupIds : 'not named';
    };
    await expect(groupsFor('staff, readers,no/id')).resolves.toEqual([
      'staff',
      'readers',
    ]);
    await expect(groupsFor('')).resolves.toEqual([]);
    await expect(groupsFor(null)).resolves.toBe('not named');
  });

  it.each([
    ['true', true],
    ['false', false],
    [null, false],
  ])(
    'takes the workflow egress grant from the authenticated web response (%s)',
    async (header, canUseInternet) => {
      const headers = new Headers();
      if (header !== null) headers.set('x-rebroid-allow-broad-egress', header);
      global.fetch = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 204, headers }));
      const service = new AutomationRunAuthorizationService(
        new ConfigService({
          app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
        }),
      );
      await expect(
        service.assertAllowed(
          'owner',
          { spec: { steps: [] } } as never,
          'app',
          {
            operation: 'attach',
          },
        ),
      ).resolves.toEqual({ canUseInternet, maxOpenApps: undefined });
    },
  );

  it.each<
    [
      { open?: string; session?: string },
      { maxOpenApps?: number; maxSessionSeconds?: number } | null,
    ]
  >([
    [
      { open: '2', session: '600' },
      { maxOpenApps: 2, maxSessionSeconds: 600 },
    ],
    [
      { open: 'unlimited' },
      { maxOpenApps: undefined, maxSessionSeconds: undefined },
    ],
    [{ open: '2', session: 'soon' }, null],
    [{}, null],
  ])(
    'reads the owner limits for a workflow connection (%j)',
    async (limits, expected) => {
      const headers = new Headers();
      if (limits.open) headers.set('x-rebroid-max-open-apps', limits.open);
      if (limits.session)
        headers.set('x-rebroid-max-session-seconds', limits.session);
      global.fetch = vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 204, headers }));
      const service = new AutomationRunAuthorizationService(
        new ConfigService({
          app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
        }),
      );
      const result = service.assertAllowed(
        'owner',
        { spec: { steps: [] } } as never,
        'phone',
        { operation: 'connect' },
      );
      if (expected) await expect(result).resolves.toMatchObject(expected);
      else
        await expect(result).rejects.toMatchObject({
          code: 'authorization_invalid_quota',
        });
    },
  );

  it('keeps the request ID when the web service cannot be reached', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    global.fetch = fetch;
    const service = new AutomationRunAuthorizationService(
      new ConfigService({
        app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
      }),
    );
    await expect(
      service.assertAllowed('owner', { spec: { steps: [] } } as never, 'app', {
        operation: 'attach',
      }),
    ).rejects.toMatchObject({
      message:
        'The web service could not be reached to authorize this workflow.',
      code: 'authorization_unreachable',
      requestId: expect.any(String),
    });
    expect(fetch).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-request-id': expect.stringMatching(/^[0-9a-f-]{36}$/),
        }),
      }),
    );
  });

  it('reads an explicit empty grant and rejects capabilities outside the defaults', async () => {
    const service = new AutomationRunAuthorizationService(
      new ConfigService({
        app: { webInternalUrl: 'http://web:3101', sharedSecret: 'secret' },
      }),
    );
    const authorize = () =>
      service.assertAllowed('owner', { spec: { steps: [] } } as never, 'app', {
        operation: 'attach',
      });
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: { [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: '' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: {
            [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: 'android.adbShell',
          },
        }),
      );

    await expect(authorize()).resolves.toMatchObject({
      defaultAiCapabilities: [],
    });
    await expect(authorize()).rejects.toMatchObject({
      code: 'authorization_invalid_capabilities',
    });
  });
});
