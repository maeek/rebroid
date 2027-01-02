import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import appConfig from './app.config';

describe('appConfig', () => {
  const load = appConfig as unknown as () => unknown;

  describe('libvirt local host', () => {
    const keys = [
      'LIBVIRT_LOCAL_HOST_ENABLED',
      'LIBVIRT_SOCKET_DIR',
      'LIBVIRT_CONSOLE_SOCKET_DIRS',
      'VM_CONSOLE_VIDEO',
    ] as const;
    const withEnvironment = (
      values: Partial<Record<(typeof keys)[number], string>>,
      check: () => void,
    ) => {
      const previous = keys.map((key) => process.env[key]);
      try {
        for (const key of keys) {
          if (values[key] === undefined) delete process.env[key];
          else process.env[key] = values[key];
        }
        check();
      } finally {
        keys.forEach((key, index) => {
          if (previous[index] === undefined) delete process.env[key];
          else process.env[key] = previous[index];
        });
      }
    };

    it('enables the host and takes an optional socket directory', () => {
      withEnvironment(
        {
          LIBVIRT_LOCAL_HOST_ENABLED: 'true',
          LIBVIRT_SOCKET_DIR: ' /run/libvirt-host ',
        },
        () =>
          expect(load()).toMatchObject({
            libvirt: {
              localHostEnabled: true,
              socketDir: '/run/libvirt-host',
            },
          }),
      );
      withEnvironment({ LIBVIRT_SOCKET_DIR: '' }, () =>
        expect(load()).toMatchObject({
          libvirt: { socketDir: '/var/run/libvirt' },
        }),
      );
    });

    it('takes a list of console socket directories, normalized', () => {
      withEnvironment(
        {
          LIBVIRT_LOCAL_HOST_ENABLED: 'true',
          LIBVIRT_CONSOLE_SOCKET_DIRS: ' /srv/qemu/ , /run/vnc,/srv/qemu',
        },
        () =>
          expect(load()).toMatchObject({
            libvirt: { consoleSocketDirs: ['/srv/qemu', '/run/vnc'] },
          }),
      );
    });

    it.each(['software', 'off', '/dev/dri/renderD129'])(
      'takes %s for the video of consoles',
      (consoleVideo) => {
        withEnvironment({ VM_CONSOLE_VIDEO: consoleVideo }, () =>
          expect(load()).toMatchObject({ libvirt: { consoleVideo } }),
        );
      },
    );

    it.each([
      [{ VM_CONSOLE_VIDEO: 'gpu' }],
      [{ VM_CONSOLE_VIDEO: '/dev/dri/../sda' }],
      [{ LIBVIRT_CONSOLE_SOCKET_DIRS: 'qemu' }],
      [{ LIBVIRT_CONSOLE_SOCKET_DIRS: '/var/lib/libvirt/qemu,run' }],
      [{ LIBVIRT_CONSOLE_SOCKET_DIRS: '/' }],
      [{ LIBVIRT_CONSOLE_SOCKET_DIRS: '/srv/../' }],
      [{ LIBVIRT_LOCAL_HOST_ENABLED: 'yes' }],
      [{ LIBVIRT_SOCKET_DIR: 'run/libvirt' }],
    ])('rejects an invalid setting at startup %#', (values) => {
      withEnvironment(values, () => expect(() => load()).toThrow());
    });
  });

  describe('stream relay', () => {
    const keys = [
      'STREAM_RELAY_SOCKET',
      'STREAM_RELAY_SHARED_SECRET',
      'ORCHESTRATOR_SHARED_SECRET',
      'CONTAINER_WORKSPACE_SUBNETS',
    ] as const;
    const previous = keys.map((key) => process.env[key]);
    beforeEach(() => {
      for (const key of keys) delete process.env[key];
    });
    afterEach(() => {
      keys.forEach((key, index) => {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index];
      });
    });

    it('takes its socket and a secret of its own', () => {
      process.env.ORCHESTRATOR_SHARED_SECRET = 'shared';
      process.env.STREAM_RELAY_SOCKET = ' /run/rebroid-stream/relay.sock ';
      process.env.STREAM_RELAY_SHARED_SECRET = 'relay';
      expect(load()).toMatchObject({
        streamRelay: {
          socketPath: '/run/rebroid-stream/relay.sock',
          sharedSecret: 'relay',
        },
      });
    });

    it.each([
      ['', ['10.213.0.0/16']],
      ['10.99.0.0/16', ['10.99.0.0/16']],
      [
        ' 172.31.9.7/20, 192.168.40.0/24 ',
        ['172.31.0.0/20', '192.168.40.0/24'],
      ],
      ['10.1.255.255/17', ['10.1.128.0/17']],
    ])('reads the workspace ranges %j', (value, workspaceSubnets) => {
      process.env.CONTAINER_WORKSPACE_SUBNETS = value;
      expect(load()).toMatchObject({ streamRelay: { workspaceSubnets } });
    });

    it.each([
      '10.0.0.0/15',
      '10.0.0.0/25',
      '10.0.0.0',
      '172.15.0.0/16',
      '172.32.0.0/16',
      '192.169.0.0/16',
      '8.8.0.0/16',
      '127.0.0.0/16',
      'fd00::/16',
      'workspaces',
      '10.213.0.0/16,',
      '10.213.0.0/16,8.8.0.0/16',
    ])('refuses the workspace ranges %j', (value) => {
      process.env.CONTAINER_WORKSPACE_SUBNETS = value;
      expect(() => load()).toThrow('private IPv4 ranges from /16 to /24');
    });
  });

  describe('container workspaces', () => {
    const keys = [
      'CONTAINER_WORKSPACE_MAX_PER_USER',
      'CONTAINER_WORKSPACE_MAX_OPEN',
      'CONTAINER_WORKSPACE_MAX_CPUS',
      'CONTAINER_WORKSPACE_MAX_MEMORY_MB',
      'CONTAINER_WORKSPACE_IDLE_MINUTES',
      'CONTAINER_WORKSPACE_ALLOW_LAN',
    ] as const;
    const previous = keys.map((key) => process.env[key]);
    beforeEach(() => {
      for (const key of keys) delete process.env[key];
    });
    afterEach(() => {
      keys.forEach((key, index) => {
        if (previous[index] === undefined) delete process.env[key];
        else process.env[key] = previous[index];
      });
    });

    it('limits every user, stops idle workspaces and keeps them from the LAN', () => {
      expect(load()).toHaveProperty('containerWorkspaces', {
        maxPerUser: 10,
        maxOpen: 3,
        maxCpus: 4,
        maxMemoryMb: 8192,
        idleMinutes: 60,
        allowLan: false,
      });
    });
  });

  describe('host agents', () => {
    const previous = process.env.REBROID_VERSION;
    afterEach(() => {
      if (previous === undefined) delete process.env.REBROID_VERSION;
      else process.env.REBROID_VERSION = previous;
    });

    it('takes the image of the release, or the latest', () => {
      delete process.env.REBROID_VERSION;
      expect(load()).toHaveProperty('hostAgents', {
        image: 'ghcr.io/maeek/rebroid/host-agent:latest',
        firewallImage: 'ghcr.io/maeek/rebroid/app:latest',
      });
      process.env.REBROID_VERSION = 'v1.2.3';
      expect(load()).toHaveProperty('hostAgents', {
        image: 'ghcr.io/maeek/rebroid/host-agent:v1.2.3',
        firewallImage: 'ghcr.io/maeek/rebroid/app:v1.2.3',
      });
    });
  });

  describe('virtual machine record cleanup', () => {
    const withGrace = (value: string | undefined, check: () => void) => {
      const previous = process.env.VM_ORPHAN_GRACE_DAYS;
      try {
        if (value === undefined) delete process.env.VM_ORPHAN_GRACE_DAYS;
        else process.env.VM_ORPHAN_GRACE_DAYS = value;
        check();
      } finally {
        if (previous === undefined) delete process.env.VM_ORPHAN_GRACE_DAYS;
        else process.env.VM_ORPHAN_GRACE_DAYS = previous;
      }
    };

    it('waits 30 days by default and takes a configured number of days', () => {
      withGrace(undefined, () =>
        expect(load()).toMatchObject({
          virtualMachines: { orphanGraceDays: 30 },
        }),
      );
      withGrace('7', () =>
        expect(load()).toMatchObject({
          virtualMachines: { orphanGraceDays: 7 },
        }),
      );
    });
  });

  describe('Android container profile', () => {
    const keys = ['REDROID_CONTAINER_PROFILE', 'REDROID_PRIVILEGED'] as const;
    const withEnvironment = (
      values: Partial<Record<(typeof keys)[number], string>>,
      check: () => void,
    ) => {
      const previous = keys.map((key) => process.env[key]);
      try {
        for (const key of keys) {
          if (values[key] === undefined) delete process.env[key];
          else process.env[key] = values[key];
        }
        check();
      } finally {
        keys.forEach((key, index) => {
          if (previous[index] === undefined) delete process.env[key];
          else process.env[key] = previous[index];
        });
      }
    };

    it.each([
      [{}, 'restricted', true],
      [{ REDROID_CONTAINER_PROFILE: 'restricted' }, 'restricted', true],
      [{ REDROID_CONTAINER_PROFILE: 'Privileged' }, 'privileged', true],
      [{ REDROID_PRIVILEGED: 'true' }, 'privileged', true],
      [{ REDROID_PRIVILEGED: 'false' }, 'unprivileged', false],
      [
        { REDROID_CONTAINER_PROFILE: 'restricted', REDROID_PRIVILEGED: 'true' },
        'restricted',
        true,
      ],
    ])('reads %j as the %s profile', (values, containerProfile, privileged) => {
      withEnvironment(values, () => {
        expect(load()).toMatchObject({
          redroid: { containerProfile, privileged },
        });
      });
    });

    it.each([
      { REDROID_CONTAINER_PROFILE: 'unprivileged' },
      { REDROID_CONTAINER_PROFILE: 'none' },
      { REDROID_CONTAINER_PROFILE: 'restricted', REDROID_PRIVILEGED: 'false' },
    ])('rejects %j', (values) => {
      withEnvironment(values, () => {
        expect(() => load()).toThrow();
      });
    });
  });

  it('refuses a keyring in the environment and names the file variable, not the keys', () => {
    const previous = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    try {
      process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'ab'.repeat(32);
      expect(() => load()).toThrow('WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE');
      expect(() => load()).not.toThrow('abab');
      process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '';
      expect(() => load()).not.toThrow();
    } finally {
      if (previous === undefined)
        delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
      else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = previous;
    }
  });
});
