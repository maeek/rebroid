import { expect, it, vi } from 'vitest';
import type {
  FeatureSupport,
  FeatureSupportProbe,
} from '../../feature-flags/contracts/feature-support-probe';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  AgentHostRecord,
  HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import type { LocalEnginePort } from '../contracts/local-engine.port';
import { DockerFeatureSupportService } from './docker-feature-support.service';

const missing: FeatureSupport = {
  status: 'missing',
  message: 'Docker socket not found.',
};

const attic: AgentHostRecord = {
  id: 'attic',
  name: 'Attic',
  enabled: true,
  docker: true,
  remoteDesktops: false,
  services: ['libvirt', 'engine'],
};

const setup = (engine: FeatureSupport, ...records: AgentHostRecord[]) => {
  let hosts = records;
  let changed = () => undefined as void;
  let probe!: FeatureSupportProbe;
  const answers: FeatureSupport[] = [];
  const check = async () => {
    answers.push(await probe.probe(new AbortController().signal));
  };
  const refreshSupport = vi.fn(check);
  const service = new DockerFeatureSupportService(
    {
      registerSupportProbe: (registered: FeatureSupportProbe) => {
        probe = registered;
        return () => undefined;
      },
      refreshSupport,
      isEnabled: (key: string) => key === 'feature.agents',
    } as unknown as FeatureFlagsService,
    {
      hosts: () => hosts,
      subscribeHosts: (listener: () => void) => {
        changed = listener;
        return () => undefined;
      },
    } as unknown as HostAgentsPort,
    { support: () => Promise.resolve(engine) } as unknown as LocalEnginePort,
  );
  service.onModuleInit();
  const change = async (...next: AgentHostRecord[]) => {
    hosts = next;
    changed();
    await new Promise(setImmediate);
  };
  return { answers, change, check, refreshSupport };
};

it('takes an agent for an engine, also before it has connected', async () => {
  for (const [record, status] of [
    [attic, 'available'],
    [{ ...attic, services: null }, 'available'],
    [{ ...attic, services: ['libvirt'] }, 'missing'],
    [{ ...attic, docker: false }, 'missing'],
    [{ ...attic, enabled: false }, 'missing'],
  ] as const) {
    const { answers, check } = setup(missing, record);
    await check();
    expect(answers).toEqual([expect.objectContaining({ status })]);
  }
  const own = setup({ status: 'unreachable', message: 'Silent.' }, attic);
  await own.check();
  expect(own.answers).toEqual([{ status: 'unreachable', message: 'Silent.' }]);
});

it('checks again once the first agent with Docker comes or the last one goes', async () => {
  const { answers, change, check, refreshSupport } = setup(missing);
  // The start of Rebroid asks by itself.
  await change(attic);
  expect(refreshSupport).not.toHaveBeenCalled();
  await change();
  await check();

  await change(attic);
  await change(attic, { ...attic, id: 'cellar' });
  expect(refreshSupport).toHaveBeenCalledTimes(1);
  expect(answers.at(-1)).toMatchObject({
    status: 'available',
    throughAgents: true,
  });
  await change({ ...attic, docker: false });
  expect(answers.at(-1)).toMatchObject({ status: 'missing' });
});
