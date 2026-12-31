import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolve } from 'node:path';
import appConfig from './app.config';

describe('appConfig', () => {
  const load = appConfig as unknown as () => unknown;

  it('binds all interfaces unless a loopback or other address is set', () => {
    const previous = process.env.ORCHESTRATOR_BIND_HOST;
    try {
      delete process.env.ORCHESTRATOR_BIND_HOST;
      expect(load()).toMatchObject({ bindHost: '0.0.0.0' });
      process.env.ORCHESTRATOR_BIND_HOST = '127.0.0.1';
      expect(load()).toMatchObject({ bindHost: '127.0.0.1' });
      process.env.ORCHESTRATOR_BIND_HOST = 'orchestrator';
      expect(() => load()).toThrow();
    } finally {
      if (previous === undefined) {
        delete process.env.ORCHESTRATOR_BIND_HOST;
      } else {
        process.env.ORCHESTRATOR_BIND_HOST = previous;
      }
    }
  });

  it.each([
    ['DOCKER_MAX_CONCURRENT_READS', '0'],
    ['MAX_CONCURRENT_LIFECYCLE_JOBS', '0'],
    ['DOCKER_MAX_CONCURRENT_LONG_OPERATIONS', '0'],
    ['DISPLAY_WEBRTC_UDP_PORT', '65536'],
  ])('rejects an out-of-range %s', (key, value) => {
    const previous = process.env[key];
    try {
      process.env[key] = value;
      expect(() => load()).toThrow();
    } finally {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  });

  it('leaves Android boot event collection off unless explicitly enabled', () => {
    const previous = process.env.REDROID_COLLECT_BOOT_EVENTS;
    try {
      delete process.env.REDROID_COLLECT_BOOT_EVENTS;
      expect(load()).toMatchObject({ redroid: { collectBootEvents: false } });
      process.env.REDROID_COLLECT_BOOT_EVENTS = 'true';
      expect(load()).toMatchObject({ redroid: { collectBootEvents: true } });
      process.env.REDROID_COLLECT_BOOT_EVENTS = 'yes';
      expect(() => load()).toThrow();
    } finally {
      if (previous === undefined)
        delete process.env.REDROID_COLLECT_BOOT_EVENTS;
      else process.env.REDROID_COLLECT_BOOT_EVENTS = previous;
    }
  });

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

    it('is off and uses the mounted run directory by default', () => {
      withEnvironment({}, () =>
        expect(load()).toMatchObject({
          libvirt: {
            localHostEnabled: false,
            socketDir: '/var/run/libvirt',
            consoleSocketDirs: [],
            consoleVideo: 'auto',
          },
        }),
      );
    });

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

    it('reaches the VNC sockets in the QEMU state directory when the local host is on', () => {
      withEnvironment({ LIBVIRT_LOCAL_HOST_ENABLED: 'true' }, () =>
        expect(load()).toMatchObject({
          libvirt: { consoleSocketDirs: ['/var/lib/libvirt/qemu'] },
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
      [{ LIBVIRT_CONSOLE_SOCKET_DIRS: '/srv\0' }],
      [{ LIBVIRT_LOCAL_HOST_ENABLED: 'yes' }],
      [{ LIBVIRT_SOCKET_DIR: 'run/libvirt' }],
      [{ LIBVIRT_SOCKET_DIR: '/run/libvirt\0' }],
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

    it('is not installed by default and takes the shared secret', () => {
      process.env.ORCHESTRATOR_SHARED_SECRET = 'shared';
      expect(load()).toHaveProperty('streamRelay', {
        socketPath: '',
        sharedSecret: 'shared',
        workspaceSubnets: ['10.213.0.0/16'],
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

    it('refuses a socket that is not an absolute path', () => {
      process.env.STREAM_RELAY_SOCKET = 'relay.sock';
      expect(() => load()).toThrow('must be an absolute path');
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

  describe('minimum of free disk space', () => {
    const previous = process.env.HOST_DISK_MIN_FREE_GB;
    afterEach(() => {
      if (previous === undefined) delete process.env.HOST_DISK_MIN_FREE_GB;
      else process.env.HOST_DISK_MIN_FREE_GB = previous;
    });

    it.each([
      [undefined, null],
      ['', null],
      ['0', 0],
      ['25', 25],
    ])('reads %p as %p', (value, minimumFreeGb) => {
      if (value === undefined) delete process.env.HOST_DISK_MIN_FREE_GB;
      else process.env.HOST_DISK_MIN_FREE_GB = value;
      expect(load()).toHaveProperty('hostDisk', { minimumFreeGb });
    });

    it.each(['-1', '1.5', 'much'])('refuses %p', (value) => {
      process.env.HOST_DISK_MIN_FREE_GB = value;
      expect(() => load()).toThrow('HOST_DISK_MIN_FREE_GB');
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

    it('takes the limits of the deployment', () => {
      process.env.CONTAINER_WORKSPACE_MAX_PER_USER = '25';
      process.env.CONTAINER_WORKSPACE_MAX_OPEN = '5';
      process.env.CONTAINER_WORKSPACE_MAX_CPUS = '16';
      process.env.CONTAINER_WORKSPACE_MAX_MEMORY_MB = '32768';
      process.env.CONTAINER_WORKSPACE_IDLE_MINUTES = '0';
      process.env.CONTAINER_WORKSPACE_ALLOW_LAN = 'true';
      expect(load()).toHaveProperty('containerWorkspaces', {
        maxPerUser: 25,
        maxOpen: 5,
        maxCpus: 16,
        maxMemoryMb: 32_768,
        idleMinutes: 0,
        allowLan: true,
      });
    });

    it.each([
      ['CONTAINER_WORKSPACE_MAX_PER_USER', '0'],
      ['CONTAINER_WORKSPACE_MAX_PER_USER', '2.5'],
      ['CONTAINER_WORKSPACE_MAX_OPEN', '0'],
      ['CONTAINER_WORKSPACE_MAX_CPUS', 'many'],
      ['CONTAINER_WORKSPACE_MAX_MEMORY_MB', '-1'],
      ['CONTAINER_WORKSPACE_IDLE_MINUTES', '-1'],
      ['CONTAINER_WORKSPACE_ALLOW_LAN', 'yes'],
    ] as const)('refuses %s=%s', (key, value) => {
      process.env[key] = value;
      expect(() => load()).toThrow(key);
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
      });
      process.env.REBROID_VERSION = 'v1.2.3';
      expect(load()).toHaveProperty('hostAgents', {
        image: 'ghcr.io/maeek/rebroid/host-agent:v1.2.3',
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

    it.each(['0', '-1', '3651', '1.5', 'soon'])(
      'rejects %s at startup',
      (value) => {
        withGrace(value, () => expect(() => load()).toThrow());
      },
    );
  });

  describe('virtual machine console limits', () => {
    const keys = [
      'VM_CONSOLE_MAX_PER_VM',
      'VM_CONSOLE_MAX_PER_USER',
      'VM_CONSOLE_MAX_SESSIONS',
      'VM_CONSOLE_IDLE_MINUTES',
      'VM_CONSOLE_MAX_HOURS',
      'VM_CONSOLE_MAX_AUTOMATION',
      'VM_CONSOLE_KEY_PACING_MS',
    ] as const;
    const withConsole = (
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

    it('allows 4 per machine, 4 per user and 64 in all by default, with no idle or time limit', () => {
      withConsole({}, () =>
        expect(load()).toMatchObject({
          virtualMachines: {
            console: {
              maxPerMachine: 4,
              maxPerUser: 4,
              maxSessions: 64,
              idleMinutes: null,
              maxHours: null,
              maxAutomation: 32,
              keyPacingMs: 10,
            },
          },
        }),
      );
    });

    it('takes configured limits', () => {
      withConsole(
        {
          VM_CONSOLE_MAX_PER_VM: '2',
          VM_CONSOLE_MAX_PER_USER: '3',
          VM_CONSOLE_MAX_SESSIONS: '10',
          VM_CONSOLE_IDLE_MINUTES: '15',
          VM_CONSOLE_MAX_HOURS: '1',
          VM_CONSOLE_MAX_AUTOMATION: '5',
          VM_CONSOLE_KEY_PACING_MS: '0',
        },
        () =>
          expect(load()).toMatchObject({
            virtualMachines: {
              console: {
                maxPerMachine: 2,
                maxPerUser: 3,
                maxSessions: 10,
                idleMinutes: 15,
                maxHours: 1,
                maxAutomation: 5,
                keyPacingMs: 0,
              },
            },
          }),
      );
    });

    it.each([
      [{ VM_CONSOLE_MAX_PER_VM: '0' }],
      [{ VM_CONSOLE_MAX_PER_USER: '-1' }],
      [{ VM_CONSOLE_MAX_SESSIONS: '1.5' }],
      [{ VM_CONSOLE_IDLE_MINUTES: 'long' }],
      [{ VM_CONSOLE_MAX_HOURS: '0' }],
      [{ VM_CONSOLE_MAX_HOURS: '597' }],
      [{ VM_CONSOLE_MAX_AUTOMATION: '0' }],
      [{ VM_CONSOLE_KEY_PACING_MS: '-1' }],
    ])('rejects an invalid limit at startup %#', (values) => {
      withConsole(values, () => expect(() => load()).toThrow());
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

  it('runs volume helpers from the orchestrator image unless BACKUP_HELPER_IMAGE is set', () => {
    const previous = process.env.BACKUP_HELPER_IMAGE;
    try {
      delete process.env.BACKUP_HELPER_IMAGE;
      expect(load()).toMatchObject({ backups: { helperImage: '' } });
      process.env.BACKUP_HELPER_IMAGE = ' rebroid/app:1.2.3 ';
      expect(load()).toMatchObject({
        backups: { helperImage: 'rebroid/app:1.2.3' },
      });
    } finally {
      if (previous === undefined) delete process.env.BACKUP_HELPER_IMAGE;
      else process.env.BACKUP_HELPER_IMAGE = previous;
    }
  });

  it('reads the backups directory, external ADB key directory and release version', () => {
    const keys = [
      'BACKUPS_DIR',
      'EXTERNAL_ADB_KEYS_DIR',
      'REBROID_VERSION',
      'WEB_RESTORE_CLI',
    ] as const;
    const previous = Object.fromEntries(
      keys.map((key) => [key, process.env[key]]),
    );
    try {
      for (const key of keys) delete process.env[key];
      expect(load()).toMatchObject({
        rebroidVersion: 'dev',
        backups: {
          dir: resolve('./data/backups'),
          externalAdbKeysDir: '',
          webRestoreCli: resolve(
            '../web/src/server/persistence/restore/cli.ts',
          ),
        },
      });
      process.env.BACKUPS_DIR = '/srv/backups';
      process.env.EXTERNAL_ADB_KEYS_DIR = '/app/external-adb-keys';
      process.env.REBROID_VERSION = ' v1.2.3 ';
      process.env.WEB_RESTORE_CLI = '/opt/cli.ts';
      expect(load()).toMatchObject({
        rebroidVersion: 'v1.2.3',
        backups: {
          dir: '/srv/backups',
          externalAdbKeysDir: '/app/external-adb-keys',
          webRestoreCli: '/opt/cli.ts',
        },
      });
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });

  it('runs the published egress adapter image of its own release', () => {
    const keys = ['EGRESS_ADAPTER_IMAGE', 'REBROID_VERSION'] as const;
    const previous = Object.fromEntries(
      keys.map((key) => [key, process.env[key]]),
    );
    const adapterImage = () =>
      (load() as { egressAdapter: { image: string } }).egressAdapter.image;
    try {
      for (const key of keys) delete process.env[key];
      expect(adapterImage()).toBe(
        'ghcr.io/maeek/rebroid/egress-adapter:latest',
      );
      process.env.REBROID_VERSION = 'v1.2.3-rc.1';
      expect(adapterImage()).toBe(
        'ghcr.io/maeek/rebroid/egress-adapter:v1.2.3-rc.1',
      );
      process.env.REBROID_VERSION = 'dev';
      expect(adapterImage()).toBe(
        'ghcr.io/maeek/rebroid/egress-adapter:latest',
      );
      process.env.EGRESS_ADAPTER_IMAGE = 'registry.example/adapter:1';
      expect(adapterImage()).toBe('registry.example/adapter:1');
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });

  it('reads where web and the workflow keyring keep the state a restore replaces', () => {
    const keys = [
      'WEB_DATABASE_PATH',
      'WEB_DEVICE_ICONS_PATH',
      'MFA_ENCRYPTION_KEY_FILE',
      'WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE',
      'WORKFLOW_INPUT_ENCRYPTION_KEYS_DEFAULT_FILE',
    ] as const;
    const previous = Object.fromEntries(
      keys.map((key) => [key, process.env[key]]),
    );
    try {
      for (const key of keys) delete process.env[key];
      expect(load()).toMatchObject({
        backups: {
          web: {
            databasePath: resolve('../web/data/web.sqlite'),
            deviceIconsDir: resolve('../web/data/device-icons'),
            mfaKeyPath: resolve('../web/data/mfa-encryption-key'),
          },
          workflowKeyringPath: resolve('./data/workflow-secrets/input-keys'),
          operatorKeyring: false,
        },
      });
      process.env.WEB_DATABASE_PATH = '/srv/web/web.sqlite';
      process.env.WEB_DEVICE_ICONS_PATH = '/srv/web/icons';
      process.env.MFA_ENCRYPTION_KEY_FILE = '/srv/web/mfa';
      process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = '/srv/keys/input-keys';
      expect(load()).toMatchObject({
        backups: {
          web: {
            databasePath: '/srv/web/web.sqlite',
            deviceIconsDir: '/srv/web/icons',
            mfaKeyPath: '/srv/web/mfa',
          },
          workflowKeyringPath: '/srv/keys/input-keys',
          operatorKeyring: true,
        },
      });
      // The image's entrypoint names the default file in both variables.
      process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_DEFAULT_FILE =
        '/srv/keys/input-keys';
      expect(load()).toMatchObject({ backups: { operatorKeyring: false } });
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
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
