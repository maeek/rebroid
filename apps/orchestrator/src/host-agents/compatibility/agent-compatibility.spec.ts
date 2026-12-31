import { describe, it, expect } from 'vitest';
import { compatibilityOf } from './agent-compatibility';
import agentSupport from './agent-support.json';

/** What the agent of this version knows. `apps/host-agent` checks that the list is whole. */
const all = new Map(
  Object.values(agentSupport.operations)
    .flat()
    .map((entry) => {
      const [name, revision = '1'] = entry.split('@');
      return [name, Number(revision)];
    }),
);
const without = (...names: string[]) =>
  new Map([...all].filter(([name]) => !names.includes(name)));
const services = ['host', 'libvirt', 'engine'];

describe('what an agent means for this Rebroid', () => {
  it('is current when it has everything', () => {
    for (const version of ['v1.1.0', 'dev']) {
      expect(
        compatibilityOf({ version, services, operations: all }, 'v1.1.0'),
      ).toEqual({ standing: 'current', supportedFrom: 'v1.0.0', missing: [] });
    }
  });

  it('is behind when it lacks something, whatever its version says', () => {
    const operations = without('engine.containers.restart');
    for (const version of ['v1.1.0', 'dev']) {
      expect(
        compatibilityOf({ version, services, operations }, 'v1.1.0'),
      ).toMatchObject({
        standing: 'behind',
        missing: ['engine.containers.restart'],
      });
    }
  });

  it('knows what v1.0.0 lacks, which cannot say it', () => {
    const { standing, missing } = compatibilityOf(
      {
        version: 'v1.0.0',
        services: ['libvirt', 'engine'],
        operations: null,
      },
      'dev',
    );
    expect(standing).toBe('behind');
    expect(missing).toContain('engine.containers.restart');
    expect(missing).toContain('host.metrics');
    expect(missing).not.toContain('engine.containers.start');
    expect(missing).not.toContain('libvirt.console.openGuest');
  });

  it('names nothing for a build that cannot say what it has', () => {
    expect(
      compatibilityOf({ version: 'dev', services, operations: null }, 'v1.1.0'),
    ).toMatchObject({ standing: 'behind', missing: [] });
  });

  it('does not miss a Docker that was left out', () => {
    const operations = new Map(
      [...all].filter(([name]) => !name.startsWith('engine.')),
    );
    expect(
      compatibilityOf(
        { version: 'dev', services: ['host', 'libvirt'], operations },
        'v1.1.0',
      ),
    ).toMatchObject({ standing: 'current', missing: [] });
  });

  it('tells an agent that is too old from one that is newer', () => {
    const of = (version: string) =>
      compatibilityOf({ version, services, operations: all }, 'v1.1.0')
        .standing;
    expect(of('v0.9.0')).toBe('too-old');
    expect(of('v1.2.0')).toBe('newer');
    expect(of('v1.1.0-rc.1')).toBe('current');
  });
});
